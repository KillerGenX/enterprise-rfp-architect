"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { clearCredentials, fetchCredentials, saveCredentials } from "@/lib/api";
import type { AuthSession, MaskedCredentialsResponse } from "@/lib/types";

interface SecurityVaultPanelProps {
  session: AuthSession | null;
  onOpenAuth: () => void;
}

export function SecurityVaultPanel({
  session,
  onOpenAuth,
}: SecurityVaultPanelProps) {
  const [vault, setVault] = useState<MaskedCredentialsResponse | null>(null);
  const [defaultProvider, setDefaultProvider] = useState<"gemini" | "openai">("gemini");
  const [embeddingMode, setEmbeddingMode] = useState<"local_free" | "byok_api">("local_free");
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState("gemini-2.5-flash");
  const [openaiKey, setOpenaiKey] = useState("");
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState("https://api.openai.com/v1");
  const [openaiModel, setOpenaiModel] = useState("gpt-4o-mini");

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadVault = useCallback(async () => {
    try {
      const data = await fetchCredentials(session);
      setVault(data);
      setDefaultProvider(data.default_provider);
      setEmbeddingMode(data.embedding_mode);
      setGeminiModel(data.gemini_model || "gemini-2.5-flash");
      setOpenaiBaseUrl(data.openai_base_url || "https://api.openai.com/v1");
      setOpenaiModel(data.openai_model || "gpt-4o-mini");
    } catch {
      // backend offline
    }
  }, [session]);

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      onOpenAuth();
      return;
    }
    setSaving(true);
    setToast(null);
    setError(null);
    try {
      const res = await saveCredentials(
        {
          default_provider: defaultProvider,
          embedding_mode: embeddingMode,
          gemini_api_key: geminiKey.trim() ? geminiKey.trim() : undefined,
          openai_api_key: openaiKey.trim() ? openaiKey.trim() : undefined,
          openai_base_url: openaiBaseUrl.trim() || undefined,
          gemini_model: geminiModel.trim() || undefined,
          openai_model: openaiModel.trim() || undefined,
        },
        session
      );
      setVault(res);
      setGeminiKey("");
      setOpenaiKey("");
      setToast("Credentials encrypted (AES-256 Fernet) and saved strictly to your user vault.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save vault");
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!session) return;
    await clearCredentials(session);
    setToast("All stored BYOK credentials wiped for your account.");
    await loadVault();
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">
          BYOK Credential Vault & Multi-User Security
        </h2>
        <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
          Bring Your Own Keys (Gemini, OpenAI, or Sovereign/Ollama custom endpoint). Keys are encrypted at rest with AES-256 Fernet, isolated per user, and never returned in plaintext.
        </p>
      </div>

      {!session && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-center justify-between gap-4">
          <div className="text-xs text-amber-900 dark:text-amber-200">
            <span className="font-semibold">Authentication required for Live Mode & BYOK Vault.</span>{" "}
            Public visitors stay safely in Zero-Cost Demo Mode.
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="shrink-0 rounded-lg bg-stone-900 dark:bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            Sign In
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 px-4 py-2.5 text-xs text-teal-800 dark:text-teal-300 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" /> {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-6 space-y-5"
      >
        <div className="flex items-center justify-between border-b border-stone-100 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Encrypted User Vault ({session ? session.email : "Not Signed In"})
            </span>
          </div>
          {session && (vault?.has_gemini_key || vault?.has_openai_key) && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:underline"
            >
              <Trash2 className="h-3.5 w-3.5" /> Wipe Keys
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1">
              Default Live LLM Provider
            </label>
            <select
              value={defaultProvider}
              onChange={(e) =>
                setDefaultProvider(e.target.value as "gemini" | "openai")
              }
              className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs"
            >
              <option value="gemini">Google Gemini API</option>
              <option value="openai">OpenAI / Custom Compatible Endpoint</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1">
              Default RAG Embedding Strategy
            </label>
            <select
              value={embeddingMode}
              onChange={(e) =>
                setEmbeddingMode(e.target.value as "local_free" | "byok_api")
              }
              className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs"
            >
              <option value="local_free">Local Free (Zero API Cost)</option>
              <option value="byok_api">BYOK API Embedding (Gemini/OpenAI)</option>
            </select>
          </div>
        </div>

        {/* Gemini BYOK */}
        <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Google Gemini API
            </span>
            {vault?.has_gemini_key && (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300">
                Saved: {vault.gemini_key_masked}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="password"
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              placeholder={
                vault?.has_gemini_key
                  ? "Enter new key to rotate..."
                  : "AIzaSy..."
              }
              className="sm:col-span-2 rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono"
            />
            <input
              type="text"
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              placeholder="gemini-2.5-flash"
              className="rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono"
            />
          </div>
        </div>

        {/* OpenAI / Custom Sovereign Endpoint */}
        <div className="rounded-xl border border-stone-200/80 dark:border-zinc-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              OpenAI / Custom Sovereign Endpoint (vLLM / Ollama / OpenRouter)
            </span>
            {vault?.has_openai_key && (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300">
                Saved: {vault.openai_key_masked}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="password"
              value={openaiKey}
              onChange={(e) => setOpenaiKey(e.target.value)}
              placeholder={
                vault?.has_openai_key ? "Enter new key to rotate..." : "sk-..."
              }
              className="sm:col-span-2 rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono"
            />
            <input
              type="text"
              value={openaiModel}
              onChange={(e) => setOpenaiModel(e.target.value)}
              placeholder="gpt-4o-mini"
              className="rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono"
            />
          </div>
          <input
            type="url"
            value={openaiBaseUrl}
            onChange={(e) => setOpenaiBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1"
            className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 transition"
          >
            {saving ? "Encrypting & Saving..." : "Encrypt & Save Credentials"}
          </button>
        </div>
      </form>
    </div>
  );
}
