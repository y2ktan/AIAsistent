"use client";

import { useEffect, useRef, useState, FormEvent, DragEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Users,
  FileText,
  Bot,
  Plug,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  ArrowLeft,
  LogOut,
  Upload,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { apiFetch, fetchSession, AuthUser } from "@/lib/api-client";
import { uploadRAGDocument, type RAGUploadProgress } from "@/lib/rag-upload";
import { HostedMCPControls, type HostedMCPMode } from "@/components/HostedMCPControls";
import {
  addLanguage,
  applyRecommendedElevenLabsVoices,
  availableCatalogLanguages,
  canRemoveLanguage,
  ELEVENLABS_CATALOG_VOICES,
  ELEVENLABS_MODEL_OPTIONS,
  includeSavedOption,
  mergeHostedLanguagePresets,
  missingDefaultProviderVoice,
  partitionVoicesByLanguage,
  removeLanguage,
  type VoiceOption,
  type VoiceLanguageSettings,
} from "@/lib/voice-languages";
import {
  formatSkillMetadata,
  getSkillToolReadiness,
  type AgentSkill,
} from "@/lib/agent-skills";

type Tab = "users" | "rag" | "agent" | "mcp" | "skills" | "audit";

interface DocRecord {
  id: string;
  title: string;
  filename: string;
  sizeBytes: number;
  status: "processing" | "ready" | "failed";
  errorMessage?: string;
  hasExtractedText: boolean;
  elevenLabsSyncStatus?: "synced" | "indexing" | "failed" | "not_synced";
  elevenLabsSyncError?: string;
  chunkCount: number;
  createdAt: string;
}

interface HostedKnowledgeBaseDocument {
  id: string;
  name: string;
  type: string;
  imported: boolean;
  localDocumentId?: string;
  localStatus?: string;
  localHasExtractedText: boolean;
}

interface HostedDocumentUpload {
  id: string;
  providerDocumentId?: string;
  name: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  errorMessage?: string;
}

function downloadFilename(contentDisposition: string | null, fallback: string) {
  const encoded = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded).replace(/[\\/]/g, "_") || fallback;
    } catch {
      return fallback;
    }
  }
  const quoted = contentDisposition?.match(/filename="([^"]+)"/i)?.[1];
  const plain = contentDisposition?.match(/filename=([^;]+)/i)?.[1]?.trim();
  return (quoted || plain || fallback).replace(/[\\/]/g, "_") || fallback;
}

interface AgentConfig {
  mode: "cascaded" | "realtime" | "elevenlabs_agent";
  elevenLabsAgentId: string;
  elevenLabsRagSyncEnabled: boolean;
  elevenLabsAgentSkillsSyncEnabled: boolean;
  assistantName: string;
  wakeAliases: string[];
  realtimeWsUrl: string;
  realtimeModel: string;
  sttBaseUrl: string;
  sttModel: string;
  llmBaseUrl: string;
  llmModel: string;
  ttsBaseUrl: string;
  ttsModel: string;
  ttsVoice: string;
  embeddingBaseUrl: string;
  embeddingModel: string;
  embeddingDim: number;
  systemInstructions: string;
  apiKeyPreview: string;
  ragTopK: number;
  ragMinSimilarity: number;
  audioFocusEnabled: boolean;
  speechProvider: "local" | "elevenlabs";
  elevenLabsSttModel: string;
  elevenLabsTtsModel: string;
  elevenLabsApiKeyPreview: string;
}

function parseWakeAliasesInput(raw: string): string[] {
  return raw
    .split(/[,，、\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function RAGProgressDisplay({ progress }: { progress: RAGTransferProgress }) {
  const phaseLabel = progress.phase
    ? progress.phase.charAt(0).toUpperCase() + progress.phase.slice(1)
    : "";
  return (
    <div aria-live="polite" className="mt-2 w-full max-w-sm text-left text-xs text-slate-300">
      <p className="truncate font-medium text-white">{progress.filename}</p>
      <p className="mt-1">
        Upload {progress.uploadPercentage}%
        {progress.phase && ` · Processing ${phaseLabel} ${progress.processingPercentage ?? 0}%`}
      </p>
      <div
        role="progressbar"
        aria-label={`${progress.filename} upload progress`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.uploadPercentage}
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-700"
      >
        <div
          className="h-full rounded-full bg-cyan-400 transition-[width]"
          style={{ width: `${progress.uploadPercentage}%` }}
        />
      </div>
      {progress.phase && (
        <div
          role="progressbar"
          aria-label={`${progress.filename} processing progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.processingPercentage ?? 0}
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-700"
        >
          <div
            className="h-full rounded-full bg-emerald-400 transition-[width]"
            style={{ width: `${progress.processingPercentage ?? 0}%` }}
          />
        </div>
      )}
    </div>
  );
}

interface TTSVoiceDiscovery {
  voices: string[];
  voiceOptions?: VoiceOption[];
  modelOptions?: { id: string; name: string }[];
  supported: boolean;
}

interface STTModelDiscovery {
  models: string[];
  supported: boolean;
}

interface MCPServer {
  id: string;
  name: string;
  transport: "streamable_http" | "sse";
  endpointUrl: string;
  authHeaderPreview: string;
  enabled: boolean;
  allowedTools: string[];
  discoveredTools: { name: string; description?: string }[];
  timeoutMs: number;
  hostedMode?: HostedMCPMode;
  hostedSyncStatus?: string;
  hostedSyncError?: string;
}

interface RAGTransferProgress extends RAGUploadProgress {
  filename: string;
  uploadPercentage: number;
}

interface AuditLog {
  id: number;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  ipAddress: string;
  outcome: string;
  createdAt: string;
}

export default function AdminPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("users");
  const [me, setMe] = useState<AuthUser | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Users state
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"user" | "admin">("user");

  // RAG state
  const [docs, setDocs] = useState<DocRecord[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<RAGTransferProgress | null>(null);
  const [replacingDocId, setReplacingDocId] = useState<string | null>(null);
  const [reindexingDocId, setReindexingDocId] = useState<string | null>(null);
  const [replacementProgress, setReplacementProgress] = useState<
    (RAGTransferProgress & { docId: string }) | null
  >(null);
  const [syncingDocId, setSyncingDocId] = useState<string | null>(null);
  const [syncingHosted, setSyncingHosted] = useState(false);
  const [savedHostedPolicy, setSavedHostedPolicy] = useState({ rag: true, skills: true });
  const [hostedKnowledgeBaseDocs, setHostedKnowledgeBaseDocs] = useState<HostedKnowledgeBaseDocument[]>([]);
  const [hostedDocumentUploads, setHostedDocumentUploads] = useState<HostedDocumentUpload[]>([]);
  const [selectedHostedDocumentIDs, setSelectedHostedDocumentIDs] = useState<string[]>([]);
  const [loadingHostedKnowledgeBase, setLoadingHostedKnowledgeBase] = useState(false);
  const [hostedKnowledgeBaseError, setHostedKnowledgeBaseError] = useState("");
  const [hostedUploadFile, setHostedUploadFile] = useState<File | null>(null);
  const [uploadingHostedFile, setUploadingHostedFile] = useState(false);
  const [retryingHostedUploadID, setRetryingHostedUploadID] = useState<string | null>(null);
  const [hostedUploadError, setHostedUploadError] = useState("");
  const [hostedUploadNotice, setHostedUploadNotice] = useState("");
  const [hostedUploadErrors, setHostedUploadErrors] = useState<Record<string, string>>({});
  const hostedUploadInputRef = useRef<HTMLInputElement>(null);
  const [hostedImportErrors, setHostedImportErrors] = useState<Record<string, string>>({});
  const [importingHostedDocumentID, setImportingHostedDocumentID] = useState<string | null>(null);
  const [hostedDownloadErrors, setHostedDownloadErrors] = useState<Record<string, string>>({});
  const [downloadingHostedDocumentID, setDownloadingHostedDocumentID] = useState<string | null>(null);

  // Agent config state
  const [cfg, setCfg] = useState<AgentConfig>({
    mode: "cascaded",
    elevenLabsAgentId: "",
    elevenLabsRagSyncEnabled: true,
    elevenLabsAgentSkillsSyncEnabled: true,
    assistantName: "Aegis",
    wakeAliases: [],
    realtimeWsUrl: "",
    realtimeModel: "",
    sttBaseUrl: "",
    sttModel: "whisper-1",
    llmBaseUrl: "",
    llmModel: "gpt-4o",
    ttsBaseUrl: "",
    ttsModel: "tts-1",
    ttsVoice: "alloy",
    embeddingBaseUrl: "",
    embeddingModel: "text-embedding-3-small",
    embeddingDim: 1536,
    systemInstructions: "",
    apiKeyPreview: "",
    ragTopK: 5,
    ragMinSimilarity: 0.35,
    audioFocusEnabled: true,
    speechProvider: "local",
    elevenLabsSttModel: "scribe_v3",
    elevenLabsTtsModel: "eleven_flash_v2_5",
    elevenLabsApiKeyPreview: "",
  });
  const [wakeAliasesInput, setWakeAliasesInput] = useState("");
  const [newApiKey, setNewApiKey] = useState("");
  const [newElevenLabsApiKey, setNewElevenLabsApiKey] = useState("");
  const [assistantAvatarFile, setAssistantAvatarFile] = useState<File | null>(null);
  const [assistantAvatarPreview, setAssistantAvatarPreview] = useState("");
  const [assistantAvatarSrc, setAssistantAvatarSrc] = useState("/api/v1/assistant-avatar");
  const [uploadingAssistantAvatar, setUploadingAssistantAvatar] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [ttsVoiceDiscovery, setTTSVoiceDiscovery] = useState<TTSVoiceDiscovery>({
    voices: [],
    supported: false,
  });
  const [sttModelDiscovery, setSTTModelDiscovery] = useState<STTModelDiscovery>({
    models: [],
    supported: false,
  });

  // Voice languages state
  const [voiceLangs, setVoiceLangs] = useState<VoiceLanguageSettings>({
    languages: [],
    defaultLanguage: "en",
    saved: false,
    catalog: [],
  });
  const voiceLangsRef = useRef(voiceLangs);
  voiceLangsRef.current = voiceLangs;
  const [selectedAddLang, setSelectedAddLang] = useState("");
  const [savingVoiceLangs, setSavingVoiceLangs] = useState(false);
  const [syncingHostedLanguages, setSyncingHostedLanguages] = useState(false);

  // MCP state
  const [mcpServers, setMcpServers] = useState<MCPServer[]>([]);
  const [hostedProxyAvailable, setHostedProxyAvailable] = useState(false);
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpAuth, setMcpAuth] = useState("");
  const [mcpTransport, setMcpTransport] = useState<"streamable_http" | "sse">("streamable_http");
  const [hiddenMCPToolServers, setHiddenMCPToolServers] = useState<Set<string>>(
    () => new Set()
  );

  // Agent Skills state
  const [agentSkills, setAgentSkills] = useState<AgentSkill[]>([]);
  const [uploadingSkill, setUploadingSkill] = useState(false);
  const [skillDropActive, setSkillDropActive] = useState(false);
  const [expandedSkills, setExpandedSkills] = useState<Set<string>>(() => new Set());

  // Audit state
  const [logs, setLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    if (!assistantAvatarFile) {
      setAssistantAvatarPreview("");
      return;
    }
    const preview = URL.createObjectURL(assistantAvatarFile);
    setAssistantAvatarPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [assistantAvatarFile]);

  useEffect(() => {
    fetchSession().then((res) => {
      if (!res) {
        router.push("/login");
        return;
      }
      if (res.user.role !== "admin") {
        router.push("/");
        return;
      }
      setMe(res.user);
      loadAll();
    });
  }, [router]);

  useEffect(() => {
    if (!me) return;

    if (cfg.mode === "cascaded" && cfg.speechProvider === "elevenlabs") {
      setVoiceLangs((current) => ({
        ...current,
        languages: applyRecommendedElevenLabsVoices(
          current.languages,
          ELEVENLABS_CATALOG_VOICES
        ),
      }));
    }

    let active = true;
    const voiceDiscoveryProvider =
      cfg.mode === "elevenlabs_agent" ? "elevenlabs" : cfg.speechProvider;
    apiFetch<TTSVoiceDiscovery>(
      `/api/v1/admin/tts-voices?provider=${encodeURIComponent(voiceDiscoveryProvider)}`
    )
      .then((voices) => {
        if (!active) return;
        setTTSVoiceDiscovery(voices);
        if (cfg.speechProvider === "elevenlabs" && voices.voiceOptions?.length) {
          setVoiceLangs((current) => ({
            ...current,
            languages: applyRecommendedElevenLabsVoices(
              current.languages,
              voices.voiceOptions ?? []
            ),
          }));
        }
      })
      .catch((err) => {
        if (!active) return;
        setTTSVoiceDiscovery({ voices: [], supported: false });
        setNotice({
          type: "err",
          text: err instanceof Error ? err.message : "Failed to discover speech voices",
        });
      });

    return () => {
      active = false;
    };
  }, [cfg.mode, cfg.speechProvider, me]);

  const elevenLabsVoiceOptions =
    ttsVoiceDiscovery.voiceOptions?.length
      ? ttsVoiceDiscovery.voiceOptions
      : ELEVENLABS_CATALOG_VOICES;
  const usesElevenLabsLanguageVoices =
    cfg.mode === "elevenlabs_agent" || cfg.speechProvider === "elevenlabs";
  const elevenLabsModelOptions =
    ttsVoiceDiscovery.modelOptions?.length
      ? ttsVoiceDiscovery.modelOptions
      : ELEVENLABS_MODEL_OPTIONS;

  async function loadAll() {
    try {
      const [uRes, dRes, cRes, vlRes, mRes, skillsRes, aRes, voicesRes, modelsRes] = await Promise.all([
        apiFetch<{ users: AuthUser[] }>("/api/v1/admin/users"),
        apiFetch<{ documents: DocRecord[] }>("/api/v1/admin/documents"),
        apiFetch<{ config: AgentConfig }>("/api/v1/admin/agent-config"),
        apiFetch<VoiceLanguageSettings>("/api/v1/admin/voice-languages"),
        apiFetch<{ servers: MCPServer[]; hostedProxyAvailable?: boolean }>("/api/v1/admin/mcp-servers"),
        apiFetch<{ skills: AgentSkill[] }>("/api/v1/admin/skills"),
        apiFetch<{ logs: AuditLog[] }>("/api/v1/admin/audit-logs"),
        apiFetch<TTSVoiceDiscovery>("/api/v1/admin/tts-voices"),
        apiFetch<STTModelDiscovery>("/api/v1/admin/stt-models"),
      ]);
      setUsers(uRes.users || []);
      setDocs(dRes.documents || []);
      if (cRes.config) {
        setSavedHostedPolicy({
          rag: cRes.config.elevenLabsRagSyncEnabled !== false,
          skills: cRes.config.elevenLabsAgentSkillsSyncEnabled !== false,
        });
        const loadedAssistantName =
          typeof cRes.config.assistantName === "string" && cRes.config.assistantName.trim() !== ""
            ? cRes.config.assistantName
            : "Aegis";
        const loadedAliases = Array.isArray(cRes.config.wakeAliases) ? cRes.config.wakeAliases : [];
        setCfg((prev) => ({
          ...prev,
          ...cRes.config,
          assistantName: loadedAssistantName,
          wakeAliases: loadedAliases,
          elevenLabsRagSyncEnabled: cRes.config.elevenLabsRagSyncEnabled !== false,
          elevenLabsAgentSkillsSyncEnabled: cRes.config.elevenLabsAgentSkillsSyncEnabled !== false,
        }));
        setWakeAliasesInput(loadedAliases.join(", "));
      }
      if (vlRes) {
        setVoiceLangs(vlRes);
        const avail = availableCatalogLanguages(vlRes.languages || [], vlRes.catalog || []);
        setSelectedAddLang(avail[0]?.code || "");
      }
      setMcpServers(mRes.servers || []);
      setHostedProxyAvailable(mRes.hostedProxyAvailable === true);
      setAgentSkills(skillsRes.skills || []);
      setLogs(aRes.logs || []);
      setTTSVoiceDiscovery(voicesRes);
      setSTTModelDiscovery(modelsRes);
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to load admin data" });
    }
  }

  async function loadHostedKnowledgeBaseDocuments() {
    setLoadingHostedKnowledgeBase(true);
    setHostedKnowledgeBaseError("");
    try {
      const result = await apiFetch<{
        documents: HostedKnowledgeBaseDocument[];
        uploads?: HostedDocumentUpload[];
      }>(
        "/api/v1/admin/hosted-documents",
      );
      const documents = result.documents || [];
      setHostedKnowledgeBaseDocs(documents);
      setHostedDocumentUploads(result.uploads || []);
      setSelectedHostedDocumentIDs((current) =>
        current.filter((id) => documents.some((document) => document.id === id))
      );
    } catch (err) {
      setHostedKnowledgeBaseError(
        err instanceof Error ? err.message : "Failed to discover hosted Knowledge Base documents",
      );
    } finally {
      setLoadingHostedKnowledgeBase(false);
    }
  }

  async function uploadHostedDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hostedUploadFile || uploadingHostedFile) return;
    setHostedUploadError("");
    setHostedUploadNotice("");
    if (hostedUploadFile.size > 20 * 1024 * 1024) {
      setHostedUploadError("Files must be 20 MB or smaller.");
      return;
    }

    const formData = new FormData();
    formData.append("file", hostedUploadFile);
    setUploadingHostedFile(true);
    try {
      const result = await apiFetch<{ upload: HostedDocumentUpload }>(
        "/api/v1/admin/hosted-document-uploads",
        { method: "POST", body: formData },
      );
      setHostedDocumentUploads((current) => [
        result.upload,
        ...current.filter((upload) => upload.id !== result.upload.id),
      ]);
      setHostedUploadFile(null);
      if (hostedUploadInputRef.current) hostedUploadInputRef.current.value = "";
      setHostedUploadNotice(
        result.upload.status === "indexing"
          ? "File attached to the hosted agent; ElevenLabs indexing is in progress."
          : "File uploaded and attached to the hosted agent.",
      );
      await loadHostedKnowledgeBaseDocuments();
    } catch (err) {
      setHostedUploadError(
        err instanceof Error ? err.message : "Could not upload the file to ElevenLabs.",
      );
    } finally {
      setUploadingHostedFile(false);
    }
  }

  async function retryHostedDocumentUpload(upload: HostedDocumentUpload) {
    if (!upload.providerDocumentId || retryingHostedUploadID !== null) return;
    setRetryingHostedUploadID(upload.id);
    setHostedUploadErrors((current) => ({ ...current, [upload.id]: "" }));
    try {
      const result = await apiFetch<{ upload: HostedDocumentUpload }>(
        `/api/v1/admin/hosted-document-uploads/${encodeURIComponent(upload.id)}/retry`,
        { method: "POST", body: "{}" },
      );
      setHostedDocumentUploads((current) => [
        result.upload,
        ...current.filter((item) => item.id !== result.upload.id),
      ]);
      setHostedUploadNotice(
        result.upload.status === "indexing"
          ? "ElevenLabs indexing is still in progress."
          : "Hosted upload is ready.",
      );
      await loadHostedKnowledgeBaseDocuments();
    } catch (err) {
      setHostedUploadErrors((current) => ({
        ...current,
        [upload.id]: err instanceof Error ? err.message : "Could not retry the hosted upload.",
      }));
    } finally {
      setRetryingHostedUploadID(null);
    }
  }

  async function downloadHostedKnowledgeBaseDocument(document: HostedKnowledgeBaseDocument) {
    setDownloadingHostedDocumentID(document.id);
    setHostedDownloadErrors((current) => ({ ...current, [document.id]: "" }));
    try {
      const response = await fetch(
        `/api/v1/admin/hosted-documents/${encodeURIComponent(document.id)}/download`,
        { credentials: "same-origin", cache: "no-store" },
      );
      if (!response.ok) {
        let message = "Could not download the hosted source file.";
        try {
          const result = await response.json() as { error?: string };
          if (result.error) message = result.error;
        } catch {
          // Keep the safe generic error when the response is not JSON.
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      const objectURL = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = objectURL;
      link.download = downloadFilename(
        response.headers.get("Content-Disposition"),
        document.name || "hosted-document",
      );
      window.document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectURL), 0);
    } catch (err) {
      setHostedDownloadErrors((current) => ({
        ...current,
        [document.id]: err instanceof Error ? err.message : "Could not download the hosted source file.",
      }));
    } finally {
      setDownloadingHostedDocumentID(null);
    }
  }

  async function importSelectedHostedDocuments(documentIDs = selectedHostedDocumentIDs) {
    const selected = [...documentIDs];
    if (selected.length === 0 || importingHostedDocumentID !== null) return;
    let importedCount = 0;
    let failedCount = 0;
    for (const id of selected) {
      setImportingHostedDocumentID(id);
      setHostedImportErrors((current) => ({ ...current, [id]: "" }));
      try {
        const result = await apiFetch<{ document: DocRecord; warning?: string }>(
          `/api/v1/admin/hosted-documents/${id}/import`,
          { method: "POST", body: "{}" },
        );
        setHostedKnowledgeBaseDocs((current) => current.map((document) =>
          document.id === id
            ? {
                ...document,
                imported: true,
                localDocumentId: result.document.id,
                localStatus: result.document.status,
                localHasExtractedText: result.document.hasExtractedText,
              }
            : document
        ));
        setDocs((current) => current.some((document) => document.id === result.document.id)
          ? current.map((document) => document.id === result.document.id ? result.document : document)
          : [result.document, ...current]);
        if (result.warning) {
          failedCount++;
          setHostedImportErrors((current) => ({ ...current, [id]: result.warning || "" }));
        } else {
          importedCount++;
        }
      } catch (err) {
        failedCount++;
        setHostedImportErrors((current) => ({
          ...current,
          [id]: err instanceof Error ? err.message : "Hosted document import failed",
        }));
      } finally {
        setImportingHostedDocumentID(null);
      }
    }
    setSelectedHostedDocumentIDs((current) => current.filter((id) => !selected.includes(id)));
    if (failedCount > 0) {
      setNotice({ type: "err", text: `${failedCount} hosted document import(s) need attention.` });
    } else if (importedCount > 0) {
      setNotice({ type: "ok", text: `${importedCount} hosted document(s) imported locally.` });
    }
  }

  async function retryHostedDocumentIndexing(document: HostedKnowledgeBaseDocument) {
    if (!document.localDocumentId) return;
    setImportingHostedDocumentID(document.id);
    setHostedImportErrors((current) => ({ ...current, [document.id]: "" }));
    try {
      const result = await apiFetch<{ document: DocRecord; warning?: string }>(
        `/api/v1/admin/documents/${document.localDocumentId}/reindex`,
        { method: "POST", body: "{}" },
      );
      setDocs((current) => current.map((item) =>
        item.id === result.document.id ? result.document : item
      ));
      setHostedKnowledgeBaseDocs((current) => current.map((item) =>
        item.id === document.id
          ? {
              ...item,
              localStatus: result.document.status,
              localHasExtractedText: result.document.hasExtractedText,
            }
          : item
      ));
      if (result.warning) {
        setHostedImportErrors((current) => ({ ...current, [document.id]: result.warning || "" }));
      }
    } catch (err) {
      setHostedImportErrors((current) => ({
        ...current,
        [document.id]: err instanceof Error ? err.message : "Hosted document indexing retry failed",
      }));
    } finally {
      setImportingHostedDocumentID(null);
    }
  }

  async function handleSyncHostedDocuments() {
    setSyncingHosted(true);
    setNotice(null);
    try {
      await apiFetch("/api/v1/admin/agent-config/sync", { method: "POST", body: "{}" });
      setNotice({
        type: "ok",
        text: `Hosted base prompt and selected MCP sync completed. RAG documents: ${savedHostedPolicy.rag ? "synchronized" : "application sync disabled"}. Agent Skills: ${savedHostedPolicy.skills ? "synchronized" : "application sync disabled"}.`,
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Hosted synchronization failed" });
    } finally {
      await loadAll();
      setSyncingHosted(false);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await apiFetch("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify({ email: newEmail, password: newPassword, role: newRole }),
      });
      setNewEmail("");
      setNewPassword("");
      setNotice({ type: "ok", text: "User account created." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Create user failed" });
    }
  }

  async function handleToggleUser(u: AuthUser, role: "user" | "admin", isActive: boolean) {
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role, isActive }),
      });
      setNotice({ type: "ok", text: `Updated ${u.email}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Update failed" });
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setNotice(null);
    try {
      let hostedWarning = "";
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("title", file.name);
        setUploadProgress({ filename: file.name, uploadPercentage: 0 });
        const result = await uploadRAGDocument<{ warning?: string }>(
          "/api/v1/admin/documents",
          fd,
          (progress) => setUploadProgress((current) =>
            current?.filename === file.name ? { ...current, ...progress } : current
          ),
        );
        if (result.warning) hostedWarning = result.warning;
      }
      setNotice(hostedWarning
        ? { type: "err", text: hostedWarning }
        : { type: "ok", text: "Document(s) uploaded and indexed." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Upload failed" });
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  async function replaceFailedDocument(docId: string, file: File) {
    setReplacingDocId(docId);
    setReplacementProgress({ docId, filename: file.name, uploadPercentage: 0 });
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await uploadRAGDocument<{ document: DocRecord; warning?: string }>(
        `/api/v1/admin/documents/${docId}/replace`,
        formData,
        (progress) => setReplacementProgress((current) =>
          current?.docId === docId ? { ...current, ...progress } : current
        ),
      );
      setDocs((current) => current.map((doc) => doc.id === docId ? result.document : doc));
      setNotice(result.warning
        ? { type: "err", text: result.warning }
        : { type: "ok", text: "Replacement PDF processed and indexed." });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "PDF replacement failed" });
    } finally {
      await loadAll();
      setReplacementProgress(null);
      setReplacingDocId(null);
    }
  }

  async function syncHostedDocument(docId: string) {
    setSyncingDocId(docId);
    setNotice(null);
    try {
      const result = await apiFetch<{ document: DocRecord; warning?: string }>(
        `/api/v1/admin/documents/${docId}/sync`,
        { method: "POST", body: "{}" },
      );
      setDocs((current) => current.map((doc) => doc.id === docId ? result.document : doc));
      setNotice(result.warning
        ? { type: "err", text: result.warning }
        : { type: "ok", text: "Document hosted synchronization completed." });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Hosted document synchronization failed" });
    } finally {
      await loadAll();
      setSyncingDocId(null);
    }
  }

  async function reindexDocument(docId: string) {
    setReindexingDocId(docId);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/documents/${docId}/reindex`, {
        method: "POST",
        body: "{}",
      });
      setNotice({ type: "ok", text: "Document indexing completed." });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Document indexing failed" });
    } finally {
      await loadAll();
      setReindexingDocId(null);
    }
  }

  async function uploadAgentSkill(file: File | null) {
    if (!file) return;
    setUploadingSkill(true);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      await apiFetch("/api/v1/admin/skills", { method: "POST", body: formData });
      setNotice({ type: "ok", text: `Agent Skill "${file.name}" uploaded or updated.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Agent Skill upload failed" });
    } finally {
      setUploadingSkill(false);
    }
  }

  async function handleToggleAgentSkill(skill: AgentSkill) {
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/skills/${skill.id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !skill.enabled }),
      });
      setNotice({ type: "ok", text: `${skill.name} ${skill.enabled ? "disabled" : "enabled"}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to update Agent Skill" });
    }
  }

  async function handleDeleteAgentSkill(skill: AgentSkill) {
    if (!window.confirm(`Delete the "${skill.name}" Agent Skill?`)) return;
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/skills/${skill.id}`, { method: "DELETE" });
      setNotice({ type: "ok", text: `${skill.name} deleted.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to delete Agent Skill" });
    }
  }

  async function handleDeleteDoc(id: string) {
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/documents/${id}`, { method: "DELETE" });
      setNotice({ type: "ok", text: "Document deleted." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Delete failed" });
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      if (cfg.mode === "cascaded" && cfg.speechProvider === "elevenlabs") {
        const missingVoice = missingDefaultProviderVoice(
          voiceLangs.languages,
          voiceLangs.defaultLanguage,
          "elevenlabs"
        );
        if (missingVoice) {
          setNotice({
            type: "err",
            text: `Assign an ElevenLabs voice for ${missingVoice.name}, the default language, before saving the configuration.`,
          });
          window.requestAnimationFrame(() => {
            document.getElementById(`elevenlabs-voice-${missingVoice.code}`)?.focus();
          });
          return;
        }

        const savedVoiceLangs = await apiFetch<VoiceLanguageSettings>(
          "/api/v1/admin/voice-languages",
          {
            method: "PUT",
            body: JSON.stringify({
              languages: voiceLangs.languages,
              defaultLanguage: voiceLangs.defaultLanguage,
            }),
          }
        );
        setVoiceLangs(savedVoiceLangs);
      }

      const payload = {
        mode: cfg.mode,
        elevenLabsAgentId: cfg.elevenLabsAgentId,
        elevenLabsRagSyncEnabled: cfg.elevenLabsRagSyncEnabled,
        elevenLabsAgentSkillsSyncEnabled: cfg.elevenLabsAgentSkillsSyncEnabled,
        assistantName: cfg.assistantName,
        wakeAliases: parseWakeAliasesInput(wakeAliasesInput),
        realtimeWsUrl: cfg.realtimeWsUrl,
        realtimeModel: cfg.realtimeModel,
        sttBaseUrl: cfg.sttBaseUrl,
        sttModel: cfg.sttModel,
        llmBaseUrl: cfg.llmBaseUrl,
        llmModel: cfg.llmModel,
        ttsBaseUrl: cfg.ttsBaseUrl,
        ttsModel: cfg.ttsModel,
        ttsVoice: cfg.ttsVoice,
        embeddingBaseUrl: cfg.embeddingBaseUrl,
        embeddingModel: cfg.embeddingModel,
        embeddingDim: Number(cfg.embeddingDim) || 1536,
        systemInstructions: cfg.systemInstructions,
        apiKey: newApiKey,
        ragTopK: Number(cfg.ragTopK) || 5,
        ragMinSimilarity: Number(cfg.ragMinSimilarity) || 0.35,
        audioFocusEnabled: cfg.audioFocusEnabled !== false,
        speechProvider: cfg.speechProvider,
        elevenLabsSttModel: cfg.elevenLabsSttModel,
        elevenLabsTtsModel: cfg.elevenLabsTtsModel,
        elevenLabsApiKey: newElevenLabsApiKey,
      };
      const res = await apiFetch<{ config: AgentConfig }>("/api/v1/admin/agent-config", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      if (res?.config) {
        const savedAliases = Array.isArray(res.config.wakeAliases) ? res.config.wakeAliases : [];
        setCfg((prev) => ({
          ...prev,
          ...res.config,
          assistantName: res.config.assistantName || "Aegis",
          wakeAliases: savedAliases,
        }));
        setWakeAliasesInput(savedAliases.join(", "));
        setSavedHostedPolicy({
          rag: res.config.elevenLabsRagSyncEnabled ?? payload.elevenLabsRagSyncEnabled,
          skills: res.config.elevenLabsAgentSkillsSyncEnabled ?? payload.elevenLabsAgentSkillsSyncEnabled,
        });
      }
      setNewApiKey("");
      setNewElevenLabsApiKey("");
      setNotice({ type: "ok", text: "AI Agent configuration saved and encrypted." });
      if (cfg.mode === "elevenlabs_agent") return;
      try {
        const [voicesRes, modelsRes] = await Promise.all([
          apiFetch<TTSVoiceDiscovery>("/api/v1/admin/tts-voices"),
          apiFetch<STTModelDiscovery>("/api/v1/admin/stt-models"),
        ]);
        setTTSVoiceDiscovery(voicesRes);
        setSTTModelDiscovery(modelsRes);
      } catch (err) {
        setNotice({
          type: "err",
          text: `Configuration saved, but provider options could not be refreshed: ${
            err instanceof Error ? err.message : "request failed"
          }`,
        });
      }
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Save failed" });
    }
  }

  async function uploadAssistantAvatar() {
    if (!assistantAvatarFile || uploadingAssistantAvatar) return;
    setNotice(null);
    if (assistantAvatarFile.size > 5 * 1024 * 1024) {
      setNotice({ type: "err", text: "Avatar images must be 5 MB or smaller." });
      return;
    }

    const formData = new FormData();
    formData.append("file", assistantAvatarFile);
    setUploadingAssistantAvatar(true);
    try {
      await apiFetch("/api/v1/admin/assistant-avatar", {
        method: "PUT",
        body: formData,
      });
      setAssistantAvatarFile(null);
      setAssistantAvatarSrc(`/api/v1/assistant-avatar?updated=${Date.now()}`);
      setNotice({ type: "ok", text: "Assistant avatar updated for all users." });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Could not upload the assistant avatar.",
      });
    } finally {
      setUploadingAssistantAvatar(false);
    }
  }

  async function handleTestConnection() {
    setTestingConn(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string; statusCode?: number }>(
        "/api/v1/admin/agent-config/test",
        {
          method: "POST",
          ...(cfg.mode === "elevenlabs_agent" ? {
            body: JSON.stringify({
              mode: cfg.mode,
              elevenLabsAgentId: cfg.elevenLabsAgentId,
              elevenLabsApiKey: newElevenLabsApiKey,
            }),
          } : {}),
        }
      );
      setNotice({
        type: res.ok ? "ok" : "err",
        text: res.ok
          ? res.message || `Connection verified (status ${res.statusCode ?? 200}).`
          : res.message || "Connection check failed.",
      });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Connection test failed" });
    } finally {
      setTestingConn(false);
    }
  }

  async function handleSaveVoiceLanguages() {
    setSavingVoiceLangs(true);
    setNotice(null);
    try {
      const res = await apiFetch<VoiceLanguageSettings>("/api/v1/admin/voice-languages", {
        method: "PUT",
        body: JSON.stringify({
          languages: voiceLangs.languages,
          defaultLanguage: voiceLangs.defaultLanguage,
        }),
      });
      setVoiceLangs(res);
      const avail = availableCatalogLanguages(res.languages || [], res.catalog || []);
      setSelectedAddLang(avail[0]?.code || "");
      setNotice({ type: "ok", text: "Voice languages saved." });
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to save voice languages" });
    } finally {
      setSavingVoiceLangs(false);
    }
  }

  async function handleImportHostedLanguages() {
    setSyncingHostedLanguages(true);
    setNotice(null);
    try {
      const response = await apiFetch<{
        defaultLanguage?: string;
        languagePresets: { code: string; elevenLabsVoice?: string; greeting?: string }[];
      }>(
        "/api/v1/admin/voice-languages/hosted"
      );
      if (!Array.isArray(response.languagePresets)) {
        throw new Error("Hosted language presets could not be read.");
      }

      const current = voiceLangsRef.current;
      const result = mergeHostedLanguagePresets(
        current.languages,
        current.catalog,
        response.languagePresets
      );
      const importedDefault = response.defaultLanguage?.trim().toLowerCase();
      const defaultLanguage =
        result.languages.find((language) => language.code.toLowerCase() === importedDefault)?.code ??
        current.defaultLanguage;
      const defaultLanguageChanged = defaultLanguage !== current.defaultLanguage;
      setVoiceLangs({ ...current, languages: result.languages, defaultLanguage });
      setSelectedAddLang((selected) => {
        const available = availableCatalogLanguages(result.languages, current.catalog);
        return available.some((language) => language.code === selected)
          ? selected
          : available[0]?.code || "";
      });

      const addedNames = result.addedCodes.map(
        (code) => current.catalog.find((language) => language.code === code)?.name || code
      );
      const updatedVoiceNames = result.updatedVoiceCodes.map(
        (code) => current.catalog.find((language) => language.code === code)?.name || code
      );
      const updatedGreetingNames = result.updatedGreetingCodes.map(
        (code) => current.catalog.find((language) => language.code === code)?.name || code
      );
      const defaultLanguageName =
        current.catalog.find((language) => language.code === defaultLanguage)?.name || defaultLanguage;
      const messages = [
        addedNames.length
          ? `Added ${addedNames.join(", ")} to the editor.`
          : "",
        updatedVoiceNames.length
          ? `Updated ElevenLabs voices for ${updatedVoiceNames.join(", ")}.`
          : "",
        updatedGreetingNames.length
          ? `Updated opening greetings for ${updatedGreetingNames.join(", ")}.`
          : "",
        defaultLanguageChanged
          ? `Default language set to ${defaultLanguageName}.`
          : "",
      ].filter(Boolean);
      if (messages.length === 0) {
        messages.push("No hosted languages, voice assignments, or greetings needed updating.");
      } else {
        messages.push("Review and save to keep these changes.");
      }
      const unsupportedMessage = result.unsupportedCodes.length
        ? ` Unsupported hosted preset codes skipped: ${result.unsupportedCodes.join(", ")}.`
        : "";
      setNotice({
        type: result.unsupportedCodes.length ? "err" : "ok",
        text: `${messages.join(" ")}${unsupportedMessage}`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to read hosted language presets",
      });
    } finally {
      setSyncingHostedLanguages(false);
    }
  }

  async function handleAddMCP(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await apiFetch("/api/v1/admin/mcp-servers", {
        method: "POST",
        body: JSON.stringify({
          name: mcpName,
          transport: mcpTransport,
          endpointUrl: mcpUrl,
          authHeader: mcpAuth,
          enabled: true,
          allowedTools: [],
          timeoutMs: 10000,
          hostedMode: "disabled",
        }),
      });
      setMcpName("");
      setMcpUrl("");
      setMcpAuth("");
      setNotice({ type: "ok", text: "MCP server registered." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to register MCP server" });
    }
  }

  async function handleDiscoverMCP(id: string) {
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/mcp-servers/${id}/discover`, { method: "POST" });
      setNotice({ type: "ok", text: "Discovered MCP tools." });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "MCP discovery failed" });
      await loadAll();
    }
  }

  async function handleToggleMCPTool(srv: MCPServer, toolName: string) {
    if (srv.hostedMode === "direct" && !window.confirm("This change shares the MCP endpoint and authentication with ElevenLabs. Direct mode requires every discovered tool to be allowlisted. External tools may send conversation data and cause side effects. Continue?")) return;
    const exists = srv.allowedTools?.includes(toolName);
    const updated = exists
      ? srv.allowedTools.filter((t) => t !== toolName)
      : [...(srv.allowedTools || []), toolName];
    try {
      await apiFetch(`/api/v1/admin/mcp-servers/${srv.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: srv.name,
          transport: srv.transport,
          endpointUrl: srv.endpointUrl,
          enabled: srv.enabled,
          allowedTools: updated,
          timeoutMs: srv.timeoutMs,
          directCredentialSharingConfirmed: srv.hostedMode === "direct",
        }),
      });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to update tool allowlist" });
      await loadAll();
    }
  }

  function handleToggleMCPToolsVisibility(serverId: string) {
    setHiddenMCPToolServers((current) => {
      const next = new Set(current);
      if (next.has(serverId)) {
        next.delete(serverId);
      } else {
        next.add(serverId);
      }
      return next;
    });
  }

  async function handleToggleMCPServer(srv: MCPServer) {
    if (!srv.enabled && srv.hostedMode === "direct" && !window.confirm("Enabling this server shares its endpoint and authentication with ElevenLabs and allows external tool side effects. Continue?")) return;
    setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/mcp-servers/${srv.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: srv.name,
          transport: srv.transport,
          endpointUrl: srv.endpointUrl,
          enabled: !srv.enabled,
          allowedTools: srv.allowedTools || [],
          timeoutMs: srv.timeoutMs,
          directCredentialSharingConfirmed: srv.hostedMode === "direct",
        }),
      });
      setNotice({ type: "ok", text: `${srv.name} ${srv.enabled ? "disabled" : "enabled"}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to update MCP server" });
      await loadAll();
    }
  }

  async function handleDeleteMCP(id: string) {
    try {
      await apiFetch(`/api/v1/admin/mcp-servers/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setNotice({ type: "err", text: err instanceof Error ? err.message : "Failed to delete MCP server" });
      await loadAll();
    }
  }

  async function handleSaveHostedMCP(srv: MCPServer, mode: HostedMCPMode, confirmed: boolean): Promise<void> {
    try {
      await apiFetch(`/api/v1/admin/mcp-servers/${srv.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: srv.name, transport: srv.transport, endpointUrl: srv.endpointUrl,
          enabled: srv.enabled, allowedTools: srv.allowedTools || [], timeoutMs: srv.timeoutMs,
          hostedMode: mode, directCredentialSharingConfirmed: mode === "direct" && confirmed,
        }),
      });
      setNotice({ type: "ok", text: "Hosted integration saved. Review its synchronization status." });
    } finally {
      await loadAll();
    }
  }

  async function handleRetryHostedMCP(id: string): Promise<void> {
    try {
      await apiFetch(`/api/v1/admin/mcp-servers/${id}/sync`, { method: "POST" });
    } finally {
      await loadAll();
    }
  }

  if (!me) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#05070F] text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin" />
      </main>
    );
  }

  const tabs: { id: Tab; label: string; icon: typeof Users }[] = [
    { id: "users", label: "Users & Roles", icon: Users },
    { id: "rag", label: "RAG Knowledge", icon: FileText },
    { id: "agent", label: "AI Agent", icon: Bot },
    { id: "mcp", label: "MCP Servers", icon: Plug },
    { id: "skills", label: "Agent Skills", icon: BookOpen },
    { id: "audit", label: "Audit Logs", icon: ShieldAlert },
  ];
  const sttModelOptions = includeSavedOption(sttModelDiscovery.models, cfg.sttModel);

  return (
    <div className="min-h-screen bg-[#05070F] text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="flex items-center gap-1.5 rounded-lg border border-slate-700/60 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Assistant
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-white">Governance Console</h1>
              <p className="text-xs text-slate-400">{me.email} • Administrator</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/60 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <nav className="mb-6 flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id);
                  if (t.id === "rag" && cfg.mode === "elevenlabs_agent") {
                    void loadHostedKnowledgeBaseDocuments();
                  }
                }}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                  active
                    ? "border border-cyan-400/40 bg-cyan-500/15 text-cyan-200"
                    : "border border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </nav>

        {notice && (
          <div
            className={`mb-6 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              notice.type === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {notice.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {tab === "users" && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateUser}
              autoComplete="off"
              className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-5 md:grid-cols-4"
            >
              <input
                type="email"
                name="new-user-email"
                autoComplete="off"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="user@organization.com"
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              />
              <input
                type="password"
                name="new-user-password"
                autoComplete="new-password"
                required
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Password (min 12 chars)"
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as "user" | "admin")}
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              >
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
              <button
                type="submit"
                className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-500"
              >
                Add User
              </button>
            </form>

            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium text-white">{u.email}</td>
                      <td className="px-4 py-3">
                        <select
                          value={u.role}
                          onChange={(e) =>
                            handleToggleUser(u, e.target.value as "user" | "admin", u.isActive)
                          }
                          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                        >
                          <option value="user">user</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs ${
                            u.isActive
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {u.isActive ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleToggleUser(u, u.role, !u.isActive)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          {u.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "rag" && (
          <div className="space-y-6">
            {cfg.mode === "elevenlabs_agent" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 p-4 text-sm text-amber-100">
                <p>
                  {savedHostedPolicy.rag
                    ? "Ready local documents sync additively to hosted RAG; dashboard-managed documents are preserved."
                    : "RAG application sync disabled. Local pgvector processing continues; dashboard-managed knowledge remains available."}
                  {" "}Manual sync always updates the base prompt and selected MCP integrations; only enabled application domains synchronize.
                  Hosted processing may incur charges. Validated hosted workflow tools run through ElevenLabs; camera and local citations are unavailable.
                </p>
                <button
                  type="button"
                  onClick={handleSyncHostedDocuments}
                  disabled={syncingHosted}
                  className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {syncingHosted && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {syncingHosted ? "Syncing hosted agent..." : "Sync / retry hosted agent"}
                </button>
              </div>
            )}
            {cfg.mode === "elevenlabs_agent" && (
              <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Import from hosted Knowledge Base</h3>
                    <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
                      Only documents attached to the configured agent are listed. Imports are local snapshots;
                      selecting an imported document again refreshes the same local record.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void loadHostedKnowledgeBaseDocuments()}
                      disabled={loadingHostedKnowledgeBase || importingHostedDocumentID !== null}
                      className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                    >
                      {loadingHostedKnowledgeBase ? "Loading..." : "Refresh list"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void importSelectedHostedDocuments()}
                      disabled={selectedHostedDocumentIDs.length === 0 || importingHostedDocumentID !== null}
                      className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {importingHostedDocumentID ? "Processing selected..." : "Import / refresh selected"}
                    </button>
                  </div>
                </div>
                {hostedKnowledgeBaseError && (
                  <p role="alert" className="text-xs text-rose-300">{hostedKnowledgeBaseError}</p>
                )}
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                  <div>
                    <h4 className="text-sm font-semibold text-white">Upload directly to ElevenLabs</h4>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      This sends the original file to hosted Knowledge Base and does not create local RAG data.
                      Direct uploads remain hosted when application RAG synchronization is disabled.
                    </p>
                  </div>
                  <form onSubmit={(event) => void uploadHostedDocument(event)} className="flex flex-wrap items-center gap-3">
                    <input
                      ref={hostedUploadInputRef}
                      type="file"
                      accept=".pdf,.docx,.md,.markdown,.txt"
                      aria-label="Upload file directly to hosted Knowledge Base"
                      onChange={(event) => setHostedUploadFile(event.currentTarget.files?.[0] || null)}
                      disabled={uploadingHostedFile}
                      className="min-w-0 flex-1 text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:text-slate-200"
                    />
                    <button
                      type="submit"
                      disabled={!hostedUploadFile || uploadingHostedFile}
                      className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {uploadingHostedFile ? "Uploading..." : "Upload to hosted agent"}
                    </button>
                    <span className="text-xs text-slate-500">PDF, DOCX, Markdown, or TXT · 20 MB max</span>
                  </form>
                  {hostedUploadError && <p role="alert" className="text-xs text-rose-300">{hostedUploadError}</p>}
                  {hostedUploadNotice && <p role="status" className="text-xs text-emerald-300">{hostedUploadNotice}</p>}
                  {hostedDocumentUploads.length > 0 && (
                    <div className="divide-y divide-slate-800/70">
                      {hostedDocumentUploads.map((upload) => (
                        <div key={upload.id} className="flex flex-wrap items-center gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-slate-200">{upload.name}</p>
                            <p className="truncate text-[11px] text-slate-500">{upload.filename}</p>
                          </div>
                          <span className={`text-xs ${
                            upload.status === "ready"
                              ? "text-emerald-300"
                              : upload.status === "failed" || upload.status === "reconciliation_pending"
                                ? "text-rose-300"
                                : "text-amber-300"
                          }`}>
                            {upload.status === "reconciliation_pending"
                              ? "Outcome uncertain"
                              : upload.status === "indexing"
                                ? "Indexing"
                                : upload.status === "attaching"
                                  ? "Attaching"
                                  : upload.status === "creating"
                                    ? "Creating"
                                    : upload.status}
                          </span>
                          {upload.providerDocumentId && upload.status !== "ready" && (
                            <button
                              type="button"
                              aria-label={`Retry hosted upload ${upload.name}`}
                              onClick={() => void retryHostedDocumentUpload(upload)}
                              disabled={retryingHostedUploadID !== null || uploadingHostedFile}
                              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                            >
                              {retryingHostedUploadID === upload.id ? "Retrying..." : "Retry hosted upload"}
                            </button>
                          )}
                          {upload.errorMessage && (
                            <p className="basis-full text-xs text-rose-300">{upload.errorMessage}</p>
                          )}
                          {hostedUploadErrors[upload.id] && (
                            <p role="alert" className="basis-full text-xs text-rose-300">
                              {hostedUploadErrors[upload.id]}
                            </p>
                          )}
                          {upload.status === "reconciliation_pending" && !upload.providerDocumentId && (
                            <p className="basis-full text-xs text-amber-200">
                              Check ElevenLabs before submitting this file again to avoid creating a duplicate.
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {loadingHostedKnowledgeBase ? (
                  <p className="text-xs text-slate-400">Loading documents attached to the hosted agent...</p>
                ) : hostedKnowledgeBaseDocs.length === 0 ? (
                  <p className="text-xs text-slate-400">No importable documents are attached to the configured agent.</p>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {hostedKnowledgeBaseDocs.map((document) => {
                      const importing = importingHostedDocumentID === document.id;
                      const downloading = downloadingHostedDocumentID === document.id;
                      const canRetryIndexing = document.imported &&
                        document.localStatus === "failed" && document.localHasExtractedText;
                      return (
                        <div key={document.id} className="flex flex-wrap items-center gap-3 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Select hosted document ${document.name}`}
                            checked={selectedHostedDocumentIDs.includes(document.id)}
                            disabled={importingHostedDocumentID !== null || loadingHostedKnowledgeBase}
                            onChange={(event) => setSelectedHostedDocumentIDs((current) =>
                              event.target.checked
                                ? [...current, document.id]
                                : current.filter((id) => id !== document.id)
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-white">{document.name}</div>
                            <div className="text-xs text-slate-500">{document.type}</div>
                          </div>
                          <div className="text-xs text-slate-300">
                            {importing
                              ? "Importing / indexing..."
                              : document.imported
                                ? `Already imported · ${document.localStatus || "unknown"}`
                                : "Available to import"}
                          </div>
                          {document.type === "file" ? (
                            <button
                              type="button"
                              onClick={() => void downloadHostedKnowledgeBaseDocument(document)}
                              disabled={downloadingHostedDocumentID !== null || importingHostedDocumentID !== null || loadingHostedKnowledgeBase}
                              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                            >
                              {downloading ? "Downloading..." : "Download original"}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-500">Original file unavailable</span>
                          )}
                          {document.imported && document.localDocumentId && (
                            <button
                              type="button"
                              onClick={() => canRetryIndexing
                                ? void retryHostedDocumentIndexing(document)
                                : void importSelectedHostedDocuments([document.id])}
                              disabled={importingHostedDocumentID !== null || loadingHostedKnowledgeBase}
                              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                            >
                              {importing
                                ? "Working..."
                                : canRetryIndexing
                                  ? "Retry indexing"
                                  : "Re-import snapshot"}
                            </button>
                          )}
                          {hostedImportErrors[document.id] && (
                            <p role="alert" className="basis-full pl-7 text-xs text-rose-300">
                              {hostedImportErrors[document.id]}
                              {document.imported && !document.localHasExtractedText &&
                                " Re-import the hosted source to retrieve its content again."}
                            </p>
                          )}
                          {hostedDownloadErrors[document.id] && (
                            <p role="alert" className="basis-full pl-7 text-xs text-rose-300">
                                {hostedDownloadErrors[document.id]}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
            <label
              onDragOver={(e: DragEvent) => e.preventDefault()}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                uploadFiles(e.dataTransfer.files);
              }}
              className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700/70 bg-slate-900/40 p-8 text-center transition hover:border-cyan-400/50"
            >
              <Upload className="mb-2 h-7 w-7 text-cyan-400" />
              <p className="text-sm font-medium text-white">
                {uploading ? "Uploading & Indexing..." : "Drop PDF, DOCX, Markdown, or TXT files here"}
              </p>
              <p className="mt-1 text-xs text-slate-400">Max 20 MB per file • Magic-byte validated</p>
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.md,.markdown,.txt"
                onChange={(e) => uploadFiles(e.target.files)}
                className="hidden"
              />
            </label>
            {uploading && uploadProgress && <RAGProgressDisplay progress={uploadProgress} />}

            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Document</th>
                    <th className="px-4 py-3">Status</th>
                    {cfg.mode === "elevenlabs_agent" && <th className="px-4 py-3">Hosted sync</th>}
                    <th className="px-4 py-3">Chunks</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {docs.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">{d.title}</div>
                        <div className="text-xs text-slate-400">{d.filename}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs ${
                            d.status === "ready"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : d.status === "failed"
                              ? "bg-rose-500/15 text-rose-300"
                              : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {d.status}
                        </span>
                        {d.errorMessage && (
                          <p className="mt-1 text-xs text-rose-300">{d.errorMessage}</p>
                        )}
                        {d.status === "failed" && !d.hasExtractedText && (
                          <p className="mt-1 text-xs text-slate-400">
                            No extracted text was retained. Upload this source again to reprocess it.
                          </p>
                        )}
                      </td>
                      {cfg.mode === "elevenlabs_agent" && (
                        <td className="px-4 py-3">
                          {(() => {
                            const syncStatus = d.elevenLabsSyncStatus || "not_synced";
                            const syncClass = syncStatus === "synced"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : syncStatus === "indexing"
                                ? "bg-amber-500/15 text-amber-300"
                                : syncStatus === "failed"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-slate-700/60 text-slate-300";
                            return (
                              <>
                                <span className={`rounded-full px-2.5 py-0.5 text-xs ${savedHostedPolicy.rag ? syncClass : "bg-slate-700/60 text-slate-300"}`}>
                                  {savedHostedPolicy.rag ? syncStatus : "Application sync disabled"}
                                </span>
                                {!savedHostedPolicy.rag && <p className="mt-1 text-xs text-slate-400">Last known hosted state: {syncStatus}</p>}
                                {savedHostedPolicy.rag && syncStatus === "failed" && d.elevenLabsSyncError && (
                                  <p className="mt-1 text-xs text-rose-300">{d.elevenLabsSyncError}</p>
                                )}
                              </>
                            );
                          })()}
                        </td>
                      )}
                      <td className="px-4 py-3 text-slate-300">{d.chunkCount}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {d.status === "failed" && d.hasExtractedText && (
                            <button
                              type="button"
                              onClick={() => void reindexDocument(d.id)}
                              disabled={reindexingDocId !== null}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {reindexingDocId === d.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              {reindexingDocId === d.id ? "Retrying..." : "Retry indexing"}
                            </button>
                          )}
                          {d.status === "failed" && d.filename.toLowerCase().endsWith(".pdf") && (
                            <div className="flex flex-col items-end">
                              <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 ${replacingDocId ? "pointer-events-none opacity-50" : ""}`}>
                                {replacingDocId === d.id
                                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  : <Upload className="h-3.5 w-3.5" />}
                                {replacingDocId === d.id ? "Processing..." : "Replace PDF"}
                                <input
                                  type="file"
                                  accept=".pdf,application/pdf"
                                  aria-label={`Replace failed PDF ${d.title}`}
                                  disabled={replacingDocId !== null}
                                  onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (file) void replaceFailedDocument(d.id, file);
                                    event.currentTarget.value = "";
                                  }}
                                  className="hidden"
                                />
                              </label>
                              {replacementProgress?.docId === d.id && (
                                <RAGProgressDisplay progress={replacementProgress} />
                              )}
                            </div>
                          )}
                          {cfg.mode === "elevenlabs_agent" && d.status === "ready" && (
                            <div className="flex flex-col items-end gap-1">
                              <button
                                type="button"
                                onClick={() => void syncHostedDocument(d.id)}
                                disabled={!savedHostedPolicy.rag || syncingDocId !== null}
                                title={!savedHostedPolicy.rag ? "Enable and save application RAG synchronization in AI Agent settings before retrying." : undefined}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {syncingDocId === d.id
                                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  : <RefreshCw className="h-3.5 w-3.5" />}
                                {syncingDocId === d.id ? "Syncing..." : "Sync / retry"}
                              </button>
                              {!savedHostedPolicy.rag && (
                                <span className="max-w-48 text-right text-[11px] leading-4 text-amber-200/80">
                                  Disabled by saved policy. Enable and save in AI Agent settings.
                                </span>
                              )}
                            </div>
                          )}
                          <button
                            onClick={() => handleDeleteDoc(d.id)}
                            aria-label={`Delete ${d.title}`}
                            className="rounded-lg border border-rose-500/30 p-1.5 text-rose-300 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {docs.length === 0 && (
                    <tr>
                      <td colSpan={cfg.mode === "elevenlabs_agent" ? 5 : 4} className="px-4 py-8 text-center text-slate-500">
                        No documents indexed yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "agent" && (
          <div className="space-y-6">
          <form
            onSubmit={handleSaveConfig}
            className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/50 p-6"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="assistant-name"
                  className="mb-1 block text-xs uppercase text-slate-400"
                >
                  Assistant Name
                </label>
                <input
                  id="assistant-name"
                  name="assistant-name"
                  type="text"
                  autoComplete="off"
                  value={cfg.assistantName}
                  onChange={(e) => setCfg({ ...cfg, assistantName: e.target.value })}
                  placeholder="Aegis / 小智"
                  className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  {cfg.mode === "elevenlabs_agent"
                    ? "Synchronizes the hosted agent persona label; backend wake-name gating does not apply."
                    : "Primary wake name required at the start of voice turns (English or Chinese, e.g. Aegis, Jarvis, 小智)."}
                </p>
              </div>
              <div className="col-span-full rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Assistant Avatar
                </h3>
                <p className="mt-1 text-[11px] text-slate-400">
                  Choose a front-facing JPEG or PNG portrait. The mouth animates with assistant speech; this image is shared with all users.
                  Maximum file size: 5 MB.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-full border border-white/15">
                    <Image
                      src={assistantAvatarPreview || assistantAvatarSrc}
                      alt="Assistant avatar preview"
                      fill
                      unoptimized
                      className="object-cover"
                      onError={(event) => {
                        event.currentTarget.src = "/assistant-avatar.jpg";
                      }}
                    />
                  </div>
                  <div className="flex flex-col items-start gap-2">
                    <label htmlFor="assistant-avatar-file" className="text-xs text-slate-300">
                      Replace portrait
                    </label>
                    <input
                      id="assistant-avatar-file"
                      type="file"
                      accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                      onChange={(event) => setAssistantAvatarFile(event.currentTarget.files?.[0] || null)}
                      className="max-w-full text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void uploadAssistantAvatar()}
                      disabled={!assistantAvatarFile || uploadingAssistantAvatar}
                      className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {uploadingAssistantAvatar ? "Uploading..." : "Upload avatar"}
                    </button>
                  </div>
                </div>
              </div>
              <div>
                <label
                  htmlFor="wake-aliases"
                  className="mb-1 block text-xs uppercase text-slate-400"
                >
                  Wake Aliases
                </label>
                <input
                  id="wake-aliases"
                  name="wake-aliases"
                  type="text"
                  autoComplete="off"
                  value={wakeAliasesInput}
                  disabled={cfg.mode === "elevenlabs_agent"}
                  onChange={(e) => setWakeAliasesInput(e.target.value)}
                  placeholder="Optional comma-separated aliases, e.g. 小智, Aegis"
                  className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Optional alternate wake names in English or Chinese separated by commas. Backend modes only.
                </p>
              </div>

              <div>
                <label htmlFor="pipeline-mode" className="mb-1 block text-xs uppercase text-slate-400">Pipeline Mode</label>
                <select
                  id="pipeline-mode"
                  value={cfg.mode}
                  onChange={(e) => setCfg({ ...cfg, mode: e.target.value as AgentConfig["mode"] })}
                  className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                >
                  <option value="cascaded">Cascaded (STT → Vision/RAG LLM → TTS)</option>
                  <option value="realtime">Realtime Multimodal WebSocket</option>
                  <option value="elevenlabs_agent">ElevenLabs Hosted Agent (Speech + RAG + Model)</option>
                </select>
              </div>
              {cfg.mode === "elevenlabs_agent" && (
                <>
                  <div className="col-span-full rounded-xl border border-amber-500/30 p-4 text-xs text-slate-300">
                    This app always synchronizes Assistant Name and System Instructions.
                    Application RAG and Agent Skill synchronization are independently optional and enabled by default.
                    Additional dashboard-managed content is preserved. The dashboard owns
                    the LLM, voice, TTS model, spoken languages, turn-taking, and retention. Speech and
                    documents are processed externally and may incur charges.
                    Use a private, authentication-enabled agent with a supported workflow and server-side tools.
                    Validated workflows and provider-managed tools run through ElevenLabs, not the local tool loop.
                    External actions may send conversation data to external services, incur charges, and cause side effects.
                    Application MCP servers remain unshared until explicitly configured. Camera input and local citations are unavailable. Test Connection checks access
                    and compatibility, not policy grounding or playback.
                  </div>
                  <div>
                    <label htmlFor="elevenlabs-agent-id" className="mb-1 block text-xs uppercase text-slate-400">Private ElevenLabs Agent ID</label>
                    <input id="elevenlabs-agent-id" type="text" autoComplete="off"
                      value={cfg.elevenLabsAgentId}
                      onChange={(e) => setCfg({ ...cfg, elevenLabsAgentId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white" />
                  </div>
                  <div className="col-span-full space-y-4 rounded-xl border border-slate-700/60 p-4">
                    <div>
                      <label htmlFor="hosted-rag-sync" className="flex items-center gap-2 text-sm text-white">
                        <input id="hosted-rag-sync" type="checkbox"
                          checked={cfg.elevenLabsRagSyncEnabled}
                          onChange={(e) => setCfg({ ...cfg, elevenLabsRagSyncEnabled: e.target.checked })} />
                        Synchronize application RAG documents
                      </label>
                      <p className="mt-1 text-xs text-slate-400">
                        Disabling detaches and deletes only tracked application-hosted documents after verification.
                        Local pgvector documents and dashboard-managed knowledge remain unchanged.
                        A cleanup failure keeps the saved policy unchanged; retry Save Encrypted Config.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="hosted-skills-sync" className="flex items-center gap-2 text-sm text-white">
                        <input id="hosted-skills-sync" type="checkbox"
                          checked={cfg.elevenLabsAgentSkillsSyncEnabled}
                          onChange={(e) => setCfg({ ...cfg, elevenLabsAgentSkillsSyncEnabled: e.target.checked })} />
                        Synchronize application Agent Skills
                      </label>
                      <p className="mt-1 text-xs text-slate-400">
                        Disabling rebuilds and verifies the application prompt without skill sections.
                        Local skills and unrelated dashboard-managed configuration remain unchanged.
                        Assistant Name, security instructions, and System Instructions still synchronize.
                      </p>
                    </div>
                  </div>
                </>
              )}
              {(cfg.mode === "elevenlabs_agent" || cfg.speechProvider === "elevenlabs") && (
                <div>
                  <label htmlFor="elevenlabs-api-key" className="mb-1 block text-xs uppercase text-slate-400">
                    ElevenLabs API Key (Write-Only{cfg.elevenLabsApiKeyPreview ? ` • Current: ${cfg.elevenLabsApiKeyPreview}` : ""})
                  </label>
                  <input id="elevenlabs-api-key" type="password" autoComplete="new-password"
                    value={newElevenLabsApiKey} onChange={(e) => setNewElevenLabsApiKey(e.target.value)}
                    placeholder={cfg.elevenLabsApiKeyPreview || "Enter ElevenLabs API key (leave blank to keep existing)"}
                    className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white" />
                </div>
              )}
              <div>
                <label htmlFor="provider-api-key" className="mb-1 block text-xs uppercase text-slate-400">
                    Provider API Key (Write-Only {cfg.apiKeyPreview ? `• Current: ${cfg.apiKeyPreview}` : ""})
                </label>
                <input
                    id="provider-api-key"
                    type="password"
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    placeholder={cfg.apiKeyPreview || "Enter new API key (leave blank to keep existing)"}
                    className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                />
              </div>
              <fieldset disabled={cfg.mode === "elevenlabs_agent"} className={cfg.mode === "elevenlabs_agent" ? "hidden" : "contents"}>
              <div>
                <label className="mb-1 block text-xs uppercase text-slate-400">
                  Cascaded Speech Provider
                </label>
                <select
                  value={cfg.speechProvider}
                  onChange={(e) =>
                    setCfg({ ...cfg, speechProvider: e.target.value as "local" | "elevenlabs" })
                  }
                  className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                >
                  <option value="local">Existing OpenAI-compatible STT + TTS</option>
                  <option value="elevenlabs">ElevenLabs STT + TTS</option>
                </select>
                <p className="mt-1 text-[11px] text-slate-400">
                  Applies to new cascaded sessions. ElevenLabs sends speech and generated text externally and may incur charges.
                </p>
              </div>
              {cfg.speechProvider === "elevenlabs" ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs uppercase text-slate-400">
                      ElevenLabs STT Model
                    </label>
                    <input
                      type="text"
                      value={cfg.elevenLabsSttModel}
                      onChange={(e) => setCfg({ ...cfg, elevenLabsSttModel: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs uppercase text-slate-400">
                      ElevenLabs TTS Model
                    </label>
                    <select
                      value={cfg.elevenLabsTtsModel}
                      onChange={(e) => setCfg({ ...cfg, elevenLabsTtsModel: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                    >
                      {cfg.elevenLabsTtsModel &&
                        !elevenLabsModelOptions.some(
                          (model) => model.id === cfg.elevenLabsTtsModel
                        ) && <option value={cfg.elevenLabsTtsModel}>{cfg.elevenLabsTtsModel}</option>}
                      {elevenLabsModelOptions.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name} ({model.id})
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Catalog defaults are available immediately; a valid saved API key refreshes this list.
                    </p>
                  </div>
                </>
              ) : null}

              {cfg.mode === "realtime" ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs uppercase text-slate-400">Realtime WebSocket URL</label>
                    <input
                      type="url"
                      value={cfg.realtimeWsUrl}
                      onChange={(e) => setCfg({ ...cfg, realtimeWsUrl: e.target.value })}
                      placeholder="wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview"
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs uppercase text-slate-400">Realtime Model</label>
                    <input
                      type="text"
                      value={cfg.realtimeModel}
                      onChange={(e) => setCfg({ ...cfg, realtimeModel: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs uppercase text-slate-400">LLM Base URL</label>
                    <input
                      type="url"
                      value={cfg.llmBaseUrl}
                      onChange={(e) => setCfg({ ...cfg, llmBaseUrl: e.target.value })}
                      placeholder="https://api.openai.com/v1"
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs uppercase text-slate-400">LLM Model</label>
                    <input
                      type="text"
                      value={cfg.llmModel}
                      onChange={(e) => setCfg({ ...cfg, llmModel: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  {cfg.speechProvider === "local" ? (
                    <>
                      <div>
                        <label className="mb-1 block text-xs uppercase text-slate-400">STT Base URL</label>
                        <input
                          type="url"
                          value={cfg.sttBaseUrl}
                          onChange={(e) => setCfg({ ...cfg, sttBaseUrl: e.target.value })}
                          placeholder="https://api.openai.com/v1"
                          className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs uppercase text-slate-400">STT Model</label>
                        {sttModelDiscovery.supported && sttModelDiscovery.models.length > 0 ? (
                          <select
                            value={cfg.sttModel}
                            onChange={(e) => setCfg({ ...cfg, sttModel: e.target.value })}
                            className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                          >
                            {sttModelOptions.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={cfg.sttModel}
                            onChange={(e) => setCfg({ ...cfg, sttModel: e.target.value })}
                            placeholder="whisper-1"
                            className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                          />
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-xs uppercase text-slate-400">TTS Base URL</label>
                        <input
                          type="url"
                          value={cfg.ttsBaseUrl}
                          onChange={(e) => setCfg({ ...cfg, ttsBaseUrl: e.target.value })}
                          placeholder="https://api.openai.com/v1"
                          className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                        />
                      </div>
                    </>
                  ) : null}
                </>
              )}
              </fieldset>

              <div>
                <label htmlFor="embedding-base-url" className="mb-1 block text-xs uppercase text-slate-400">Embedding Base URL</label>
                <input
                  id="embedding-base-url"
                  type="url"
                  value={cfg.embeddingBaseUrl}
                  onChange={(e) => setCfg({ ...cfg, embeddingBaseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="embedding-model" className="mb-1 block text-xs uppercase text-slate-400">Embedding Model</label>
                <input
                  id="embedding-model"
                  type="text"
                  value={cfg.embeddingModel}
                  onChange={(e) => setCfg({ ...cfg, embeddingModel: e.target.value })}
                  className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label htmlFor="system-instructions" className="mb-1 block text-xs uppercase text-slate-400">System Instructions</label>
              <textarea
                id="system-instructions"
                rows={3}
                value={cfg.systemInstructions}
                onChange={(e) => setCfg({ ...cfg, systemInstructions: e.target.value })}
                className="w-full rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              />
              {cfg.mode === "elevenlabs_agent" && (
                <p className="mt-1 text-xs text-slate-400">
                  Automatically synchronized to the hosted agent when saved.
                </p>
              )}
            </div>

            <fieldset disabled={cfg.mode === "elevenlabs_agent"} className={cfg.mode === "elevenlabs_agent" ? "hidden" : "contents"}>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-700/60 bg-slate-950/50 p-4">
              <input
                type="checkbox"
                checked={cfg.audioFocusEnabled !== false}
                onChange={(e) => setCfg({ ...cfg, audioFocusEnabled: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                <span className="block text-sm font-medium text-white">Audio Focus</span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-400">
                  Isolate the near-field speaker and filter ambient environmental noise before
                  WebRTC audio transmission. Enabled by default and used by new voice sessions.
                </span>
              </span>
            </label>
            </fieldset>

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                className="rounded-xl bg-cyan-600 px-5 py-2 text-sm font-medium text-white hover:bg-cyan-500"
              >
                Save Encrypted Config
              </button>
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
              >
                {testingConn && <Loader2 className="h-4 w-4 animate-spin" />}
                Test Connection
              </button>
            </div>
          </form>

          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div>
              <h2 className="text-base font-semibold text-white">Voice languages</h2>
              <p className="mt-1 text-xs text-slate-400">
                Choose which spoken languages the assistant handles, assign a speech voice per language, and pick one default language for fallback replies.
                {cfg.mode === "elevenlabs_agent" && " The hosted agent must already support configured languages; saving syncs assigned ElevenLabs voices and optional greetings to matching language presets. The default language remains fallback guidance."}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Opening greetings are optional. Hosted sessions use the default-language greeting, then English; if English is blank, the dashboard greeting is preserved.
              </p>
              {cfg.mode === "elevenlabs_agent" && (
                <button
                  type="button"
                  onClick={handleImportHostedLanguages}
                  disabled={syncingHostedLanguages}
                  className="mt-3 flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {syncingHostedLanguages && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {syncingHostedLanguages ? "Syncing languages..." : "Sync languages from ElevenLabs"}
                </button>
              )}
            </div>

            <div className="space-y-2">
              {voiceLangs.languages.map((lang) => {
                const isDefault = lang.code === voiceLangs.defaultLanguage;
                const removable = canRemoveLanguage(lang.code, voiceLangs.defaultLanguage);
                const voiceGroups = partitionVoicesByLanguage(ttsVoiceDiscovery.voices, lang.code);
                const listedVoices = includeSavedOption(
                  [...voiceGroups.recommended, ...voiceGroups.others],
                  lang.voice
                );
                const hasUnlistedSavedVoice =
                  lang.voice !== "" && !ttsVoiceDiscovery.voices.includes(lang.voice);
                return (
                  <div
                    key={lang.code}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2.5"
                  >
                    <div className="min-w-[160px]">
                      <span className="text-sm font-medium text-white">{lang.name}</span>
                      <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[11px] uppercase text-slate-400">
                        {lang.code}
                      </span>
                    </div>

                    <div className="flex-1 min-w-[180px]">
                      {!usesElevenLabsLanguageVoices ? (
                        <>
                          <p className="mb-1 text-[11px] uppercase text-slate-500">Existing provider voice</p>
                          {ttsVoiceDiscovery.supported && ttsVoiceDiscovery.voices.length > 0 ? (
                        <select
                          value={lang.voice}
                          onChange={(e) => {
                            const voice = e.target.value;
                            setVoiceLangs((prev) => ({
                              ...prev,
                              languages: prev.languages.map((item) =>
                                item.code === lang.code ? { ...item, voice } : item
                              ),
                            }));
                          }}
                          aria-label={`Voice for ${lang.name}`}
                          className="w-full rounded-lg border border-slate-700/60 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                        >
                          <option value="">None (fallback to default)</option>
                          {hasUnlistedSavedVoice && (
                            <option value={lang.voice}>Saved custom voice: {lang.voice}</option>
                          )}
                          {voiceGroups.recommended.length > 0 && (
                            <optgroup label="Recommended">
                              {voiceGroups.recommended.map((voice) => (
                                <option key={voice} value={voice}>
                                  {voice}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="All voices">
                            {listedVoices
                              .filter(
                                (voice) =>
                                  !voiceGroups.recommended.includes(voice) &&
                                  !(hasUnlistedSavedVoice && voice === lang.voice)
                              )
                              .map((voice) => (
                                <option key={voice} value={voice}>
                                  {voice}
                                </option>
                              ))}
                          </optgroup>
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={lang.voice}
                          onChange={(e) => {
                            const voice = e.target.value;
                            setVoiceLangs((prev) => ({
                              ...prev,
                              languages: prev.languages.map((item) =>
                                item.code === lang.code ? { ...item, voice } : item
                              ),
                            }));
                          }}
                          placeholder="Voice name (e.g. af_heart, zf_xiaoxiao)"
                          aria-label={`Voice for ${lang.name}`}
                          className="w-full rounded-lg border border-slate-700/60 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                        />
                          )}
                          {lang.voice.trim() === "" && (
                            <p className="mt-1 text-[11px] text-amber-400/90">
                              No voice assigned — replies will be spoken in the default language.
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="mb-1 text-[11px] uppercase text-slate-500">ElevenLabs voice</p>
                        <select
                          value={lang.elevenLabsVoice || ""}
                          id={`elevenlabs-voice-${lang.code}`}
                          onChange={(e) => {
                            const elevenLabsVoice = e.target.value;
                            setVoiceLangs((prev) => ({
                              ...prev,
                              languages: prev.languages.map((item) =>
                                item.code === lang.code ? { ...item, elevenLabsVoice } : item
                              ),
                            }));
                          }}
                          aria-label={`ElevenLabs voice for ${lang.name}`}
                          className="w-full rounded-lg border border-slate-700/60 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                        >
                          <option value="">None</option>
                          {lang.elevenLabsVoice &&
                            !elevenLabsVoiceOptions.some(
                              (voice) => voice.id === lang.elevenLabsVoice
                            ) && (
                              <option value={lang.elevenLabsVoice}>
                                Saved custom voice: {lang.elevenLabsVoice}
                              </option>
                            )}
                          {elevenLabsVoiceOptions.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name}
                              {voice.language ? ` [${voice.language}]` : ""}
                              {" "}
                              ({voice.id})
                            </option>
                          ))}
                        </select>
                          {(lang.elevenLabsVoice || "").trim() === "" && (
                            <p className="mt-1 text-[11px] text-amber-400/90">
                              No voice assigned — replies will be spoken in the default language.
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    <div className="basis-full">
                      <label
                        htmlFor={`voice-language-greeting-${lang.code}`}
                        className="mb-1 block text-[11px] uppercase text-slate-500"
                      >
                        Opening greeting (optional)
                      </label>
                      <textarea
                        id={`voice-language-greeting-${lang.code}`}
                        aria-label={`Opening greeting for ${lang.name}`}
                        value={lang.greeting ?? ""}
                        onChange={(e) => {
                          const greeting = e.target.value;
                          setVoiceLangs((prev) => ({
                            ...prev,
                            languages: prev.languages.map((item) =>
                              item.code === lang.code ? { ...item, greeting } : item
                            ),
                          }));
                        }}
                        rows={2}
                        placeholder={`Optional ${lang.name} greeting`}
                        className="w-full rounded-lg border border-slate-700/60 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                      />
                    </div>

                    <label className="flex items-center gap-1.5 text-xs text-slate-300">
                      <input
                        type="radio"
                        name="defaultVoiceLanguage"
                        checked={isDefault}
                        onChange={() =>
                          setVoiceLangs((prev) => ({ ...prev, defaultLanguage: lang.code }))
                        }
                      />
                      Default
                    </label>

                    <button
                      type="button"
                      disabled={!removable}
                      title={
                        removable
                          ? `Remove ${lang.name}`
                          : "Choose another default language before removing this one"
                      }
                      onClick={() => {
                        setVoiceLangs((prev) => {
                          const nextList = removeLanguage(prev.languages, prev.defaultLanguage, lang.code);
                          const avail = availableCatalogLanguages(nextList, prev.catalog);
                          if (!selectedAddLang && avail[0]) setSelectedAddLang(avail[0].code);
                          return { ...prev, languages: nextList };
                        });
                      }}
                      className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                value={selectedAddLang}
                onChange={(e) => setSelectedAddLang(e.target.value)}
                aria-label="Language to add"
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              >
                {availableCatalogLanguages(voiceLangs.languages, voiceLangs.catalog).map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name} ({item.code})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedAddLang}
                onClick={() => {
                  if (!selectedAddLang) return;
                  setVoiceLangs((prev) => {
                    const nextList = addLanguage(prev.languages, prev.catalog, selectedAddLang);
                    const avail = availableCatalogLanguages(nextList, prev.catalog);
                    setSelectedAddLang(avail[0]?.code || "");
                    return { ...prev, languages: nextList };
                  });
                }}
                className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                Add Language
              </button>
              <button
                type="button"
                disabled={savingVoiceLangs}
                onClick={handleSaveVoiceLanguages}
                className="ml-auto flex items-center gap-2 rounded-xl bg-cyan-600 px-5 py-2 text-sm font-medium text-white hover:bg-cyan-500 disabled:opacity-60"
              >
                {savingVoiceLangs && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Voice Languages
              </button>
            </div>
          </div>
          </div>
        )}

        {tab === "mcp" && (
          <div className="space-y-6">
            <p className="text-sm text-slate-400">New MCP servers are not shared with hosted agents. Discover and allowlist tools, then explicitly choose a hosted integration below.</p>
            <form
              onSubmit={handleAddMCP}
              autoComplete="off"
              className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-5 md:grid-cols-5"
            >
              <input
                type="text"
                name="mcp-server-name"
                autoComplete="off"
                required
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
                placeholder="Server Name"
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              />
              <select
                value={mcpTransport}
                onChange={(e) => setMcpTransport(e.target.value as "streamable_http" | "sse")}
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              >
                <option value="streamable_http">Streamable HTTP</option>
                <option value="sse">SSE</option>
              </select>
              <input
                type="url"
                name="mcp-server-url"
                autoComplete="off"
                required
                value={mcpUrl}
                onChange={(e) => setMcpUrl(e.target.value)}
                placeholder="https://mcp.example.com/mcp"
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              />
              <input
                type="password"
                name="mcp-bearer-token"
                autoComplete="new-password"
                value={mcpAuth}
                onChange={(e) => setMcpAuth(e.target.value)}
                placeholder="Bearer token (optional)"
                className="rounded-xl border border-slate-700/60 bg-slate-950/70 px-3 py-2 text-sm text-white"
              />
              <button
                type="submit"
                className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-500"
              >
                Register MCP
              </button>
            </form>

            <div className="space-y-4">
              {mcpServers.map((s) => {
                const toolsHidden = hiddenMCPToolServers.has(s.id);
                const toolsPanelId = `mcp-tools-${s.id}`;
                return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5"
                  >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-medium text-white">{s.name}</h3>
                      <p className="text-xs text-slate-400">
                        {s.transport} • {s.endpointUrl}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleMCPServer(s)}
                        className={`rounded-lg border px-3 py-1.5 text-xs ${
                          s.enabled
                            ? "border-amber-500/30 text-amber-200 hover:bg-amber-500/10"
                            : "border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/10"
                        }`}
                      >
                        {s.enabled ? "Disable Server" : "Enable Server"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDiscoverMCP(s.id)}
                        className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 px-3 py-1.5 text-xs text-cyan-200 hover:bg-cyan-500/15"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Discover Tools
                      </button>
                      {s.discoveredTools && s.discoveredTools.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleToggleMCPToolsVisibility(s.id)}
                          aria-expanded={!toolsHidden}
                          aria-controls={toolsPanelId}
                          className="rounded-lg border border-slate-600/60 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/30"
                        >
                          {toolsHidden ? "Show Tools" : "Hide Tools"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteMCP(s.id)}
                        className="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/15"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  <HostedMCPControls
                    mode={s.hostedMode}
                    status={s.hostedSyncStatus}
                    error={s.hostedSyncError}
                    allowedTools={s.allowedTools || []}
                    proxyAvailable={hostedProxyAvailable}
                    onSave={(mode, confirmed) => handleSaveHostedMCP(s, mode, confirmed)}
                    onRetry={() => handleRetryHostedMCP(s.id)}
                  />
                  {s.discoveredTools && s.discoveredTools.length > 0 && !toolsHidden && (
                    <div id={toolsPanelId} className="mt-4 flex flex-wrap gap-2">
                      {s.discoveredTools.map((tool) => {
                        const checked = s.allowedTools?.includes(tool.name);
                        return (
                          <label
                            key={tool.name}
                            className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-700/70 bg-slate-950/60 px-3 py-2 text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleMCPTool(s, tool.name)}
                              className="mt-0.5"
                            />
                            <span>
                              <span className="block font-medium text-slate-200">{tool.name}</span>
                              <span className="mt-0.5 block max-w-sm text-slate-400">
                                {tool.description || "No description provided."}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "skills" && (
          <div className="space-y-6">
            {cfg.mode === "elevenlabs_agent" && (
              <p className="rounded-xl border border-slate-700/60 p-4 text-sm text-slate-300">
                {savedHostedPolicy.skills
                  ? "Agent Skill application sync enabled. Enabled local skills synchronize into the hosted prompt and require available hosted tools."
                  : "Agent Skill application sync disabled. Uploads, toggles, and deletion stay local; dashboard-managed configuration remains unchanged. Hosted skill-tool readiness does not apply."}
              </p>
            )}
            <label
              onDragEnter={(e: DragEvent<HTMLLabelElement>) => {
                e.preventDefault();
                setSkillDropActive(true);
              }}
              onDragOver={(e: DragEvent<HTMLLabelElement>) => e.preventDefault()}
              onDragLeave={() => setSkillDropActive(false)}
              onDrop={(e: DragEvent<HTMLLabelElement>) => {
                e.preventDefault();
                setSkillDropActive(false);
                void uploadAgentSkill(e.dataTransfer.files[0] || null);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-slate-900/40 p-8 text-center transition ${
                skillDropActive
                  ? "border-cyan-400 bg-cyan-500/10"
                  : "border-slate-700/70 hover:border-cyan-400/50"
              }`}
            >
              {uploadingSkill ? (
                <Loader2 className="mb-2 h-7 w-7 animate-spin text-cyan-400" />
              ) : (
                <Upload className="mb-2 h-7 w-7 text-cyan-400" />
              )}
              <p className="text-sm font-medium text-white">
                {uploadingSkill ? "Uploading Agent Skill..." : "Drop a SKILL.md or ZIP bundle here"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Supports .md, .markdown, and .zip • Maximum upload size 2 MB
              </p>
              <input
                type="file"
                accept=".md,.markdown,.zip"
                disabled={uploadingSkill}
                onChange={(e) => {
                  void uploadAgentSkill(e.target.files?.[0] || null);
                  e.currentTarget.value = "";
                }}
                className="hidden"
              />
            </label>

            {agentSkills.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
                No Agent Skills uploaded yet.
              </div>
            ) : (
              <div className="space-y-4">
                {agentSkills.map((skill) => {
                  const metadata = formatSkillMetadata(skill);
                  const toolReadiness = cfg.mode === "elevenlabs_agent" && !savedHostedPolicy.skills
                    ? []
                    : getSkillToolReadiness(skill.allowedTools || [], mcpServers, cfg.mode === "elevenlabs_agent");
                  const isExpanded = expandedSkills.has(skill.id);
                  return (
                    <article
                      key={skill.id}
                      className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-medium text-white">{skill.name}</h3>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                skill.enabled
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-slate-700/70 text-slate-300"
                              }`}
                            >
                              {skill.enabled ? "Enabled" : "Disabled"}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-slate-300">{skill.description}</p>
                          <p className="mt-2 text-xs text-slate-500">
                            {metadata.sourceLabel} · {metadata.referenceFileLabel} · {metadata.fileSizeLabel} · {skill.filename}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleAgentSkill(skill)}
                            className={`rounded-lg border px-3 py-1.5 text-xs ${
                              skill.enabled
                                ? "border-amber-500/30 text-amber-200 hover:bg-amber-500/10"
                                : "border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/10"
                            }`}
                          >
                            {skill.enabled ? "Disable" : "Enable"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAgentSkill(skill)}
                            className="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/15"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {toolReadiness.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {toolReadiness.map((tool) => (
                            <span
                              key={tool.toolName}
                              title={tool.serverNames.length > 0 ? `Available on ${tool.serverNames.join(", ")}` : "No enabled MCP server currently allows this tool"}
                              className={`rounded-lg border px-2.5 py-1 text-xs ${
                                tool.status === "ready"
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                                  : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                              }`}
                            >
                              {tool.status === "ready" ? "Ready" : "Unconfigured"} · {tool.toolName}
                            </span>
                          ))}
                        </div>
                      )}
                      {toolReadiness.length === 0 && (
                        <p className="mt-4 text-xs text-slate-500">No MCP tools referenced by this skill.</p>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setExpandedSkills((current) => {
                            const next = new Set(current);
                            if (next.has(skill.id)) next.delete(skill.id);
                            else next.add(skill.id);
                            return next;
                          });
                        }}
                        aria-expanded={isExpanded}
                        className="mt-4 flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
                      >
                        {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        {isExpanded ? "Hide instructions" : "Preview instructions"}
                      </button>
                      {isExpanded && (
                        <div className="mt-3 space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                          <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-300">
                            {skill.instructions}
                          </pre>
                          {skill.referenceFilePaths.length > 0 && (
                            <div className="border-t border-slate-800 pt-3">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                Reference files
                              </p>
                              <ul className="space-y-1 text-xs text-slate-400">
                                {skill.referenceFilePaths.map((referencePath) => (
                                  <li key={referencePath} className="font-mono">{referencePath}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === "audit" && (
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 text-slate-400">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-white">{l.actorEmail || "system"}</td>
                    <td className="px-4 py-2.5 font-mono text-cyan-300">{l.action}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 ${
                          l.outcome === "success"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {l.outcome}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">{l.ipAddress}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
