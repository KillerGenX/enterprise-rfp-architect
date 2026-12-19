"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Trash2 } from "lucide-react";
import { clearCredentials, fetchCredentials, saveCredentials } from "@/lib/api";
import { isSupabaseConfigured } from "@/lib/supabase";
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
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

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
      // offline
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
    setNotice(null);
    try {
      const res = await saveCredentials(
        {
          default_provider: defaultProvider,
          embedding_mode: embeddingMode,
          gemini_api_key: geminiKey.trim() || undefined,
          openai_api_key: openaiKey.trim() || undefined,
          openai_base_url: openaiBaseUrl.trim() || undefined,
          gemini_model: geminiModel.trim() || undefined,
          openai_model: openaiModel.trim() || undefined,
        },
        session
      );
      setVault(res);
      setGeminiKey("");
      setOpenaiKey("");
      setNotice({
        type: "ok",
        text: "Credentials encrypted at rest (AES-256 Fernet) and bound strictly to your user ID.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save credentials",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!session) return;
    await clearCredentials(session);
    setNotice({ type: "ok", text: "All stored BYOK keys permanently wiped." });
    await loadVault();
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-white dark:bg-[#0E1116]">
      <div className="h-12 shrink-0 px-6 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold tracking-tight">BYOK & Security Vault</h1>
          <span className="text-[11px] font-mono text-teal-700 dark:text-teal-400">
            {isSupabaseConfigured ? "Supabase Auth Connected" : "Local Multi-User Mode"}
          </span>
        </div>
        {session && (vault?.has_gemini_key || vault?.has_openai_key) && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:underline"
          >
            <Trash2 className="h-3.5 w-3.5" /> Revoke all keys
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        <form
          onSubmit={handleSave}
          className="max-w-4xl mx-auto divide-y divide-[#E6E4DE] dark:divide-[#1D222B]"
        >
          {notice && (
            <div
              className={`px-6 py-3 text-xs flex items-center gap-2 ${
                notice.type === "err"
                  ? "text-rose-700 dark:text-rose-400 bg-rose-50/60 dark:bg-rose-950/20"
                  : "text-teal-800 dark:text-teal-300 bg-teal-50/60 dark:bg-teal-950/20"
              }`}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              {notice.text}
            </div>
          )}

          {/* Stripe 2-Col Section 1: Identity & Isolation */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 px-6 py-6">
            <div>
              <h2 className="text-xs font-semibold">Workspace Identity</h2>
              <p className="text-xs text-[#5C6270] dark:text-[#8C95A6] mt-1 leading-relaxed">
                Public visitors stay in Demo Mode. Sign in with Supabase Auth to unlock multi-user RLS isolation and Live LLM credentials.
              </p>
            </div>
            <div className="md:col-span-2 flex items-center justify-between border border-[#E6E4DE] dark:border-[#1D222B] rounded-lg px-4 py-3">
              <div>
                <div className="text-xs font-medium">
                  {session ? session.email : "Not signed in (Demo Sandbox)"}
                </div>
                <div className="text-[11px] font-mono text-[#5C6270] dark:text-[#8C95A6] mt-0.5">
                  {session ? `UID: ${session.userId}` : "Sign in to encrypt and store personal API keys"}
                </div>
              </div>
              {!session && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="rounded-md bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-700"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>

          {/* Stripe 2-Col Section 2: Default Routing */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 px-6 py-6">
            <div>
              <h2 className="text-xs font-semibold">Model & Embedding Defaults</h2>
              <p className="text-xs text-[#5C6270] dark:text-[#8C95A6] mt-1 leading-relaxed">
                Choose your preferred Live LLM engine and whether custom RAG documents use free local vectors or your BYOK embedding API.
              </p>
            </div>
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6] mb-1">
                  Live LLM Provider
                </label>
                <select
                  value={defaultProvider}
                  onChange={(e) => setDefaultProvider(e.target.value as "gemini" | "openai")}
                  className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs"
                >
                  <option value="gemini">Google Gemini API</option>
                  <option value="openai">OpenAI / Custom Sovereign Endpoint</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6] mb-1">
                  RAG Embedding Engine
                </label>
                <select
                  value={embeddingMode}
                  onChange={(e) => setEmbeddingMode(e.target.value as "local_free" | "byok_api")}
                  className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs"
                >
                  <option value="local_free">Local Free (0 Cost Multilingual)</option>
                  <option value="byok_api">BYOK API Vector (Gemini / OpenAI)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Stripe 2-Col Section 3: Google Gemini Key */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 px-6 py-6">
            <div>
              <h2 className="text-xs font-semibold">Google Gemini BYOK</h2>
              <p className="text-xs text-[#5C6270] dark:text-[#8C95A6] mt-1 leading-relaxed">
                Stored encrypted with AES-256 Fernet. Never returned in plaintext.
              </p>
              {vault?.has_gemini_key && (
                <div className="mt-2 inline-block font-mono text-[11px] text-teal-700 dark:text-teal-400">
                  Active: {vault.gemini_key_masked}
                </div>
              )}
            </div>
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder={vault?.has_gemini_key ? "Paste new key to rotate..." : "AIzaSy..."}
                className="sm:col-span-2 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs font-mono focus:outline-none focus:border-teal-600"
              />
              <input
                type="text"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs font-mono focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          {/* Stripe 2-Col Section 4: OpenAI / Sovereign Custom Endpoint */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 px-6 py-6">
            <div>
              <h2 className="text-xs font-semibold">OpenAI / Custom Endpoint</h2>
              <p className="text-xs text-[#5C6270] dark:text-[#8C95A6] mt-1 leading-relaxed">
                Works with OpenAI, OpenRouter, Azure OpenAI, vLLM, or Sovereign private LLM gateways.
              </p>
              {vault?.has_openai_key && (
                <div className="mt-2 inline-block font-mono text-[11px] text-teal-700 dark:text-teal-400">
                  Active: {vault.openai_key_masked}
                </div>
              )}
            </div>
            <div className="md:col-span-2 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="password"
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  placeholder={vault?.has_openai_key ? "Paste new key to rotate..." : "sk-..."}
                  className="sm:col-span-2 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs font-mono focus:outline-none focus:border-teal-600"
                />
                <input
                  type="text"
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  className="rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <input
                type="url"
                value={openaiBaseUrl}
                onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs font-mono focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="px-6 py-5 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-teal-600 hover:bg-teal-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50 transition"
            >
              {saving ? "Encrypting..." : "Save Encrypted Vault"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
