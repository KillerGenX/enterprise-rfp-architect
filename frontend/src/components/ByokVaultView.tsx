"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
  Trash2,
  Save,
  Lock,
  Loader2,
  Search,
  RefreshCw,
  Check,
  Upload,
  Cloud,
  Sparkles,
  Globe,
} from "lucide-react";
import type { VaultSummary } from "@/lib/types";
import { FocusStage } from "@/components/ui/MotionPrimitives";

type ProviderId = "gemini" | "vertex" | "openai";

interface DiscoveredModel {
  id: string;
  label: string;
  meta: string;
}

interface ByokVaultViewProps {
  vault: VaultSummary | null;
  isAuthenticated: boolean;
  onOpenAuth: () => void;
  onScanModels: (payload: {
    provider: ProviderId;
    api_key?: string;
    openai_base_url?: string;
    vertex_service_account_json?: string;
    vertex_project_id?: string;
    vertex_location?: string;
  }) => Promise<{ count: number; models: DiscoveredModel[] }>;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  onClear: () => Promise<void>;
}

const OPENAI_PRESETS: Array<{ label: string; url: string; defaultModel?: string }> = [
  { label: "Enterprise AI Gateway (Local :8004)", url: "http://127.0.0.1:8004/v1", defaultModel: "gateway-auto" },
  { label: "OpenAI", url: "https://api.openai.com/v1" },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "Groq", url: "https://api.groq.com/openai/v1" },
  { label: "DeepSeek", url: "https://api.deepseek.com/v1" },
];

const VERTEX_LOCATIONS = [
  { id: "global", label: "global (Recommended · newest models)" },
  { id: "asia-southeast1", label: "asia-southeast1 (Singapore)" },
  { id: "us-central1", label: "us-central1 (Iowa, USA)" },
  { id: "europe-west4", label: "europe-west4 (Netherlands)" },
];

export default function ByokVaultView({
  vault,
  isAuthenticated,
  onOpenAuth,
  onScanModels,
  onSave,
  onClear,
}: ByokVaultViewProps) {
  const [provider, setProvider] = useState<ProviderId>(
    vault?.default_provider || "gemini"
  );
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState(vault?.gemini_model || "");
  const [openaiKey, setOpenaiKey] = useState("");
  const [openaiModel, setOpenaiModel] = useState(vault?.openai_model || "");
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(
    vault?.openai_base_url || "https://api.openai.com/v1"
  );

  // Google Cloud Vertex AI (Service Account JSON)
  const [vertexSaJson, setVertexSaJson] = useState("");
  const [vertexSaEmailPreview, setVertexSaEmailPreview] = useState("");
  const [vertexProjectId, setVertexProjectId] = useState(
    vault?.vertex_project_id || ""
  );
  const [vertexLocation, setVertexLocation] = useState(
    vault?.vertex_location || "global"
  );
  const [vertexModel, setVertexModel] = useState(
    vault?.vertex_model || "gemini-2.5-flash"
  );
  const saFileRef = useRef<HTMLInputElement>(null);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedModels, setScannedModels] = useState<
    Record<ProviderId, DiscoveredModel[]>
  >({
    gemini: [],
    vertex: [],
    openai: [],
  });
  const [modelSearch, setModelSearch] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!vault) return;
    setProvider(vault.default_provider || "gemini");
    if (vault.gemini_model) setGeminiModel(vault.gemini_model);
    if (vault.openai_model) setOpenaiModel(vault.openai_model);
    if (vault.openai_base_url) setOpenaiBaseUrl(vault.openai_base_url);
    if (vault.vertex_project_id) setVertexProjectId(vault.vertex_project_id);
    if (vault.vertex_location) setVertexLocation(vault.vertex_location);
    if (vault.vertex_model) setVertexModel(vault.vertex_model);
  }, [vault]);

  const activeModels = scannedModels[provider];
  const selectedModel =
    provider === "gemini"
      ? geminiModel
      : provider === "vertex"
        ? vertexModel
        : openaiModel;
  const setSelectedModel = (val: string) => {
    if (provider === "gemini") setGeminiModel(val);
    else if (provider === "vertex") setVertexModel(val);
    else setOpenaiModel(val);
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return activeModels;
    return activeModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q)
    );
  }, [activeModels, modelSearch]);

  const parseSaPreview = (raw: string) => {
    setVertexSaJson(raw);
    setScanError(null);
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        if (obj.project_id) setVertexProjectId(String(obj.project_id));
        if (obj.client_email) setVertexSaEmailPreview(String(obj.client_email));
      }
    } catch {
      setVertexSaEmailPreview("");
    }
  };

  const handleUploadSaFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const text = await files[0].text();
    parseSaPreview(text);
    if (saFileRef.current) saFileRef.current.value = "";
  };

  const canScan =
    provider === "gemini"
      ? Boolean(geminiKey.trim() || vault?.has_gemini_key)
      : provider === "vertex"
        ? Boolean(vertexSaJson.trim() || vault?.has_vertex_key)
        : Boolean(openaiKey.trim() || vault?.has_openai_key);

  const handleScan = async () => {
    setScanning(true);
    setScanError(null);
    try {
      const res = await onScanModels({
        provider,
        api_key:
          provider === "gemini"
            ? geminiKey.trim() || undefined
            : provider === "openai"
              ? openaiKey.trim() || undefined
              : undefined,
        openai_base_url:
          provider === "openai" ? openaiBaseUrl.trim() : undefined,
        vertex_service_account_json:
          provider === "vertex" ? vertexSaJson.trim() || undefined : undefined,
        vertex_project_id:
          provider === "vertex" ? vertexProjectId.trim() || undefined : undefined,
        vertex_location:
          provider === "vertex" ? vertexLocation.trim() || "global" : undefined,
      });
      setScannedModels((prev) => ({ ...prev, [provider]: res.models }));
      setModelSearch("");
      if (
        res.models.length > 0 &&
        !res.models.some((m) => m.id === selectedModel)
      ) {
        setSelectedModel(res.models[0].id);
      }
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : "Could not scan models"
      );
    } finally {
      setScanning(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        default_provider: provider,
        openai_base_url: openaiBaseUrl.trim(),
        vertex_project_id: vertexProjectId.trim(),
        vertex_location: vertexLocation.trim() || "global",
      };
      if (geminiModel.trim()) payload.gemini_model = geminiModel.trim();
      if (openaiModel.trim()) payload.openai_model = openaiModel.trim();
      if (vertexModel.trim()) payload.vertex_model = vertexModel.trim();
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (openaiKey.trim()) payload.openai_api_key = openaiKey.trim();
      if (vertexSaJson.trim())
        payload.vertex_service_account_json = vertexSaJson.trim();
      await onSave(payload);
      setGeminiKey("");
      setOpenaiKey("");
      setVertexSaJson("");
      setVertexSaEmailPreview("");
    } finally {
      setSaving(false);
    }
  };

  const hasAnyKey = Boolean(
    vault?.has_gemini_key || vault?.has_vertex_key || vault?.has_openai_key
  );

  const providers: Array<{
    id: ProviderId;
    label: string;
    description: string;
    ready: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: "vertex",
      label: "Google Cloud Vertex AI",
      description: "Service account JSON",
      ready: Boolean(vault?.has_vertex_key),
      icon: <Cloud className="h-4 w-4" />,
    },
    {
      id: "gemini",
      label: "Gemini AI Studio",
      description: "Google AI API key",
      ready: Boolean(vault?.has_gemini_key),
      icon: <Sparkles className="h-4 w-4" />,
    },
    {
      id: "openai",
      label: "OpenAI-Compatible",
      description: "OpenAI, OpenRouter, Groq",
      ready: Boolean(vault?.has_openai_key),
      icon: <Globe className="h-4 w-4" />,
    },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
            API Keys
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Bring your own encrypted LLM credentials with live model discovery across the suite.
          </p>
        </div>

        {isAuthenticated && hasAnyKey && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-[12.5px] font-medium text-[var(--status-danger)] transition-colors hover:border-[var(--status-danger)]/35 hover:bg-[var(--status-danger-bg)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear vault
          </button>
        )}
      </div>

      {!isAuthenticated ? (
        <div className="surface-card flex flex-col items-start gap-5 p-7 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div className="max-w-md">
              <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Sign in to manage your credential vault
              </h2>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Demo mode operates offline with synthetic estimates. Sign in with your Supabase account to connect Google Cloud Vertex AI, Gemini AI Studio, or OpenAI-compatible endpoints.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="btn-primary inline-flex h-10 shrink-0 items-center rounded-[10px] px-5 text-[13.5px] font-medium cursor-pointer"
          >
            Sign in
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="surface-card overflow-hidden">
          {/* Quiet Encryption Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-6 py-3.5">
            <span className="inline-flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: hasAnyKey
                    ? "var(--accent)"
                    : "var(--text-muted)",
                }}
              />
              <span>
                AES-256 encrypted vault · PII masking active · synced to Supabase
              </span>
            </span>
            {hasAnyKey && (
              <span className="text-[12px] font-medium text-[var(--accent-strong)]">
                Key connected
              </span>
            )}
          </div>

          {/* Step 1: Provider Selection Cards */}
          <div className="border-b border-[var(--border-hairline)] px-6 py-5">
            <div className="mb-3 text-[12.5px] font-medium text-[var(--text-secondary)]">
              1. Select provider
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {providers.map((p) => {
                const active = provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setProvider(p.id);
                      setScanError(null);
                      setModelSearch("");
                    }}
                    className={`group flex flex-col items-start gap-2 rounded-[12px] border p-3.5 text-left transition-all cursor-pointer ${
                      active
                        ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-app)]/60 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/70"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={
                          active
                            ? "text-[var(--accent-strong)]"
                            : "text-[var(--text-secondary)]"
                        }
                      >
                        {p.icon}
                      </span>
                      {p.ready ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent-strong)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                          Saved
                        </span>
                      ) : active ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)] leading-snug">
                        {p.label}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                        {p.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Crossfading Provider Form Fields */}
          <div className="border-b border-[var(--border-hairline)] px-6 py-5">
            <AnimatePresence mode="wait">
              <FocusStage stageKey={provider}>
                {provider === "vertex" ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--text-primary)]">
                          2. Google Cloud Service Account JSON
                        </div>
                        <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                          Upload your key file or paste the raw JSON credentials below.
                        </p>
                      </div>
                      <div>
                        <input
                          ref={saFileRef}
                          type="file"
                          accept=".json,application/json"
                          onChange={(e) => handleUploadSaFile(e.target.files)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => saFileRef.current?.click()}
                          className="btn-secondary inline-flex h-8.5 items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-medium cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Upload .json file
                        </button>
                      </div>
                    </div>

                    {(vertexSaEmailPreview ||
                      vault?.vertex_service_account_email) && (
                      <div className="flex items-center gap-2 rounded-[10px] bg-[var(--status-ok-bg)] px-3.5 py-2.5 text-[12px] text-[var(--status-ok)]">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-ok)]" />
                        <span className="truncate font-mono">
                          {vertexSaEmailPreview ||
                            vault?.vertex_service_account_email}
                        </span>
                        {vault?.has_vertex_key && !vertexSaJson && (
                          <span className="shrink-0 font-sans text-[11.5px] opacity-85">
                            (stored encrypted)
                          </span>
                        )}
                      </div>
                    )}

                    <textarea
                      rows={4}
                      value={vertexSaJson}
                      onChange={(e) => parseSaPreview(e.target.value)}
                      placeholder={
                        vault?.has_vertex_key
                          ? "Encrypted Service Account JSON is active. Upload or paste a new JSON only to replace it."
                          : 'Paste GCP Service Account JSON here, or click "Upload .json file" above...'
                      }
                      className="input-field w-full p-3 font-mono text-[11.5px] leading-relaxed"
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="vertex-project-id"
                          className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          GCP Project ID (auto-detected)
                        </label>
                        <input
                          id="vertex-project-id"
                          value={vertexProjectId}
                          onChange={(e) => setVertexProjectId(e.target.value)}
                          placeholder="e.g. my-gcp-project-id"
                          className="input-field h-9.5 w-full px-3 font-mono text-[12.5px]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="vertex-location"
                          className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          Vertex AI region
                        </label>
                        <select
                          id="vertex-location"
                          value={vertexLocation}
                          onChange={(e) => setVertexLocation(e.target.value)}
                          className="input-field h-9.5 w-full px-2.5 text-[12.5px]"
                        >
                          {VERTEX_LOCATIONS.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Ensure Vertex AI API is enabled with the Vertex AI User role assigned.
                      </p>
                      <button
                        type="button"
                        onClick={handleScan}
                        disabled={!canScan || scanning}
                        className="btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                      >
                        {scanning ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Verify &amp; scan models
                      </button>
                    </div>

                    {scanError && (
                      <p className="text-[12px] text-[var(--status-danger)]">
                        {scanError}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {provider === "openai" && (
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="openai-base-url"
                            className="text-[12px] font-medium text-[var(--text-secondary)]"
                          >
                            Base URL endpoint
                          </label>
                          <div className="flex flex-wrap gap-1">
                            {OPENAI_PRESETS.map((p) => {
                              const picked = openaiBaseUrl === p.url;
                              return (
                                <button
                                  key={p.label}
                                  type="button"
                                  onClick={() => {
                                    setOpenaiBaseUrl(p.url);
                                    if (p.defaultModel) setOpenaiModel(p.defaultModel);
                                  }}
                                  className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                                    picked
                                      ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                                      : "bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {p.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <input
                          id="openai-base-url"
                          value={openaiBaseUrl}
                          onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                          placeholder="https://api.openai.com/v1"
                          className="input-field h-9.5 w-full px-3 font-mono text-[12.5px]"
                        />
                      </div>
                    )}

                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="provider-api-key"
                          className="text-[12.5px] font-medium text-[var(--text-primary)]"
                        >
                          2.{" "}
                          {provider === "gemini"
                            ? "Gemini AI Studio API key"
                            : "API key"}
                        </label>
                        {provider === "gemini" && vault?.has_gemini_key && (
                          <span className="font-mono text-[11.5px] text-[var(--accent-strong)]">
                            Saved: {vault.gemini_key_masked}
                          </span>
                        )}
                        {provider === "openai" && vault?.has_openai_key && (
                          <span className="font-mono text-[11.5px] text-[var(--accent-strong)]">
                            Saved: {vault.openai_key_masked}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          id="provider-api-key"
                          type="password"
                          value={provider === "gemini" ? geminiKey : openaiKey}
                          onChange={(e) =>
                            provider === "gemini"
                              ? setGeminiKey(e.target.value)
                              : setOpenaiKey(e.target.value)
                          }
                          placeholder={
                            provider === "gemini"
                              ? vault?.has_gemini_key
                                ? "Stored key active (paste a new AIza... key to replace)"
                                : "AIza..."
                              : vault?.has_openai_key
                                ? "Stored key active (paste a new sk-... key to replace)"
                                : "sk-..."
                          }
                          className="input-field h-10 flex-1 px-3 font-mono text-[12.5px]"
                        />
                        <button
                          type="button"
                          onClick={handleScan}
                          disabled={!canScan || scanning}
                          className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-4 text-[12.5px] font-medium cursor-pointer"
                        >
                          {scanning ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          Scan models
                        </button>
                      </div>

                      {scanError && (
                        <p className="mt-2 text-[12px] text-[var(--status-danger)]">
                          {scanError}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </FocusStage>
            </AnimatePresence>
          </div>

          {/* Step 3: Live Model Picker */}
          <div className="space-y-3 px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="active-model-input"
                className="text-[12.5px] font-medium text-[var(--text-primary)]"
              >
                3. Active model
              </label>
              {activeModels.length > 0 && (
                <span className="text-[12px] font-medium text-[var(--accent-strong)] tabular-nums">
                  {activeModels.length} live models discovered
                </span>
              )}
            </div>

            {activeModels.length > 0 ? (
              <div className="overflow-hidden rounded-[12px] bg-[var(--bg-subtle)]/55">
                {activeModels.length > 6 && (
                  <div className="relative border-b border-[var(--border-hairline)] px-3.5 py-2.5">
                    <Search className="pointer-events-none absolute left-6 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="Filter discovered models..."
                      className="h-7 w-full bg-transparent pl-7 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                )}
                <div className="max-h-56 divide-y divide-[var(--border-hairline)] overflow-y-auto">
                  {filteredModels.map((m) => {
                    const picked = selectedModel === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedModel(m.id)}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                          picked
                            ? "bg-[var(--accent-soft)]"
                            : "hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {m.label}
                          </div>
                          <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                            {m.id}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {m.meta && (
                            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                              {m.meta}
                            </span>
                          )}
                          {picked && (
                            <Check
                              className="h-4 w-4 text-[var(--accent-strong)]"
                              strokeWidth={2.2}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                  {filteredModels.length === 0 && (
                    <div className="px-4 py-6 text-center text-[12.5px] text-[var(--text-muted)]">
                      No models match “{modelSearch}”.
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  id="active-model-input"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  placeholder="Scan models above to load live options, or enter a model ID"
                  className="input-field h-9.5 w-full px-3 font-mono text-[12.5px]"
                />
                <p className="text-[12px] text-[var(--text-muted)]">
                  Provide your credentials and click Scan models to verify access and choose a live model.
                </p>
              </div>
            )}
          </div>

          {/* Footer Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-6 py-4">
            <div className="min-w-0 text-[12px] text-[var(--text-muted)]">
              {selectedModel.trim() ? (
                <span className="truncate">
                  Selected:{" "}
                  <span className="font-mono text-[var(--text-primary)]">
                    {selectedModel.trim()}
                  </span>
                </span>
              ) : (
                <span>Select or enter a model to save</span>
              )}
            </div>
            <button
              type="submit"
              disabled={saving || !selectedModel.trim()}
              className="btn-primary inline-flex h-10 items-center gap-2 rounded-[10px] px-5 text-[13.5px] font-medium cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save &amp; encrypt
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
