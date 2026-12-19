"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { clearCredentials, fetchCredentials, saveCredentials } from "@/lib/api";
import { isSupabaseConfigured } from "@/lib/supabase";
import type { AuthSession, MaskedCredentialsResponse } from "@/lib/types";
import { BentoCard, TactileButton } from "@/components/ui/MotionPrimitives";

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
        text: "API keys encrypted at rest (AES-256 Fernet) and isolated to your account.",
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
    setNotice({ type: "ok", text: "All stored BYOK keys wiped cleanly." });
    await loadVault();
  };

  return (
    <div className="max-w-4xl space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">BYOK & Security Vault</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Multi-user Supabase Auth + AES-256 encrypted Bring Your Own Key vault. Keys never return in plaintext.
          </p>
        </div>
        {session && (vault?.has_gemini_key || vault?.has_openai_key) && (
          <TactileButton variant="danger" size="sm" onClick={handleClear}>
            <Trash2 className="h-3.5 w-3.5" /> Wipe Stored Keys
          </TactileButton>
        )}
      </div>

      {notice && (
        <div
          className={`rounded-xl px-4 py-3 text-xs flex items-center gap-2 border ${
            notice.type === "err"
              ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
              : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          }`}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" /> {notice.text}
        </div>
      )}

      <BentoCard className="p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-zinc-500">
            {isSupabaseConfigured ? "Supabase Auth Connected" : "Local Multi-User Mode"}
          </div>
          <div className="text-base font-semibold mt-0.5">
            {session ? session.email : "Public Demo Sandbox (Not Signed In)"}
          </div>
        </div>
        {!session && (
          <TactileButton variant="emerald" pill onClick={onOpenAuth}>
            Sign In to Unlock BYOK
          </TactileButton>
        )}
      </BentoCard>

      <BentoCard className="overflow-hidden">
        <form
          onSubmit={handleSave}
          className="divide-y divide-zinc-100 dark:divide-[#262626]"
        >
          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <h3 className="text-sm font-semibold">Default Providers</h3>
              <p className="text-xs text-zinc-500 mt-1">
                Configure default LLM engine & RAG vector strategy.
              </p>
            </div>
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-500 mb-1.5">Live LLM</label>
                <select
                  value={defaultProvider}
                  onChange={(e) => setDefaultProvider(e.target.value as "gemini" | "openai")}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2"
                >
                  <option value="gemini">Google Gemini API</option>
                  <option value="openai">OpenAI / Sovereign Endpoint</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-500 mb-1.5">RAG Embedding</label>
                <select
                  value={embeddingMode}
                  onChange={(e) => setEmbeddingMode(e.target.value as "local_free" | "byok_api")}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2"
                >
                  <option value="local_free">Local Free (0 Cost)</option>
                  <option value="byok_api">BYOK API Vector</option>
                </select>
              </div>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-emerald-600" /> Google Gemini
              </h3>
              {vault?.has_gemini_key && (
                <div className="mt-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                  Saved: {vault.gemini_key_masked}
                </div>
              )}
            </div>
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder={vault?.has_gemini_key ? "Rotate key..." : "AIzaSy..."}
                className="sm:col-span-2 rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
              />
              <input
                type="text"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-emerald-600" /> OpenAI / Custom LLM
              </h3>
              <p className="text-xs text-zinc-500 mt-1">
                Supports OpenAI, OpenRouter, Ollama, or Sovereign vLLM.
              </p>
              {vault?.has_openai_key && (
                <div className="mt-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                  Saved: {vault.openai_key_masked}
                </div>
              )}
            </div>
            <div className="md:col-span-2 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="password"
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  placeholder={vault?.has_openai_key ? "Rotate key..." : "sk-..."}
                  className="sm:col-span-2 rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
                />
                <input
                  type="text"
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  className="rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
                />
              </div>
              <input
                type="url"
                value={openaiBaseUrl}
                onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="px-6 py-4 flex justify-end bg-zinc-50/50 dark:bg-[#171717]">
            <TactileButton type="submit" variant="emerald" pill disabled={saving}>
              {saving ? "Encrypting..." : "Encrypt & Save Vault"}
            </TactileButton>
          </div>
        </form>
      </BentoCard>
    </div>
  );
}
