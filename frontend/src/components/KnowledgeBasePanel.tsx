"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Database,
  FileUp,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  deleteKBDocument,
  listKBDocuments,
  searchKBDocuments,
  uploadKBDocument,
} from "@/lib/api";
import type {
  AuthSession,
  KBCitationHit,
  KBDocumentSummary,
} from "@/lib/types";

interface KnowledgeBasePanelProps {
  session: AuthSession | null;
  onOpenAuth: () => void;
}

export function KnowledgeBasePanel({
  session,
  onOpenAuth,
}: KnowledgeBasePanelProps) {
  const [docs, setDocs] = useState<KBDocumentSummary[]>([]);
  const [embeddingMode, setEmbeddingMode] = useState<"local_free" | "byok_api">(
    "local_free"
  );
  const [apiProvider, setApiProvider] = useState<"gemini" | "openai">("gemini");
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<KBCitationHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await listKBDocuments(session);
      setDocs(list);
    } catch {
      // backend might be offline
    }
  }, [session]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const created = await uploadKBDocument(
        file,
        embeddingMode,
        apiProvider,
        session
      );
      setStatusMsg(
        `Indexed "${created.filename}" (${created.chunk_count} chunks · ${created.embedding_mode} · ${created.embedding_dim}d).`
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleDelete = async (docId: string) => {
    try {
      await deleteKBDocument(docId, session);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleHitTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const results = await searchKBDocuments(query.trim(), session, 5);
      setHits(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Knowledge Base & Dynamic RAG Studio
          </h2>
          <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
            Upload your own reference PDFs, DOCX rate cards, playbooks, or sanitized proposals. Indexed chunks are strictly isolated per user and automatically cited during RFP analysis.
          </p>
        </div>
        <div className="text-xs px-3 py-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B]">
          Scope:{" "}
          <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">
            {session ? session.email : "demo-public (shared sandbox)"}
          </span>
          {!session && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="ml-2 underline text-stone-700 dark:text-zinc-300"
            >
              Sign in for private KB
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50 dark:bg-teal-950/30 px-4 py-2.5 text-xs text-teal-800 dark:text-teal-300">
          {statusMsg}
        </div>
      )}

      {/* Upload + Embedding Strategy Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-zinc-300">
              Ingest Reference Document
            </h3>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1.5">
              Embedding Engine
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEmbeddingMode("local_free")}
                className={`rounded-lg px-3 py-2 text-xs font-medium border text-left transition ${
                  embeddingMode === "local_free"
                    ? "border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300"
                    : "border-stone-200 dark:border-zinc-700 hover:bg-stone-50 dark:hover:bg-zinc-800/50"
                }`}
              >
                <div className="font-semibold">Local Free (0 Cost)</div>
                <div className="text-[10px] opacity-75">256d Multilingual + BM25</div>
              </button>
              <button
                type="button"
                onClick={() => setEmbeddingMode("byok_api")}
                className={`rounded-lg px-3 py-2 text-xs font-medium border text-left transition ${
                  embeddingMode === "byok_api"
                    ? "border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300"
                    : "border-stone-200 dark:border-zinc-700 hover:bg-stone-50 dark:hover:bg-zinc-800/50"
                }`}
              >
                <div className="font-semibold">BYOK API Vector</div>
                <div className="text-[10px] opacity-75">Gemini / OpenAI Embedding</div>
              </button>
            </div>
          </div>

          {embeddingMode === "byok_api" && (
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1">
                Embedding Provider (Uses Encrypted Vault Key)
              </label>
              <select
                value={apiProvider}
                onChange={(e) =>
                  setApiProvider(e.target.value as "gemini" | "openai")
                }
                className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-1.5 text-xs"
              >
                <option value="gemini">Google Gemini (text-embedding-004)</option>
                <option value="openai">OpenAI (text-embedding-3-small)</option>
              </select>
            </div>
          )}

          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-300 dark:border-zinc-700 hover:border-teal-600 dark:hover:border-teal-500 bg-stone-50/50 dark:bg-zinc-900/40 p-6 cursor-pointer transition">
            <FileUp className="h-6 w-6 text-stone-400 dark:text-zinc-500 mb-2" />
            <span className="text-xs font-semibold">
              {uploading ? "Parsing, Chunking & Embedding..." : "Click to upload PDF, DOCX, TXT, or MD"}
            </span>
            <span className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1">
              Playbooks, product specs, SLA guides, rate cards
            </span>
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv"
              disabled={uploading}
              onChange={handleUpload}
              className="hidden"
            />
          </label>
        </div>

        {/* RAG Hit Testing Console */}
        <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-zinc-300">
              Retrieval Hit Testing (Hybrid BM25 + Vector RRF)
            </h3>
          </div>

          <form onSubmit={handleHitTest} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Test query against your uploaded docs (e.g. SLA Sovereign Cloud OJK)..."
              className="flex-1 rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-teal-600"
            />
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 transition"
            >
              <Search className="h-3.5 w-3.5" />
              {searching ? "Testing..." : "Test Retrieval"}
            </button>
          </form>

          {hits.length === 0 ? (
            <div className="rounded-lg border border-stone-200/70 dark:border-zinc-800 bg-stone-50/40 dark:bg-zinc-900/30 p-6 text-center text-xs text-stone-500 dark:text-zinc-400">
              Upload a reference document on the left and run a hit test to inspect chunk relevance scores.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {hits.map((h) => (
                <div
                  key={h.chunk_id}
                  className="rounded-lg border border-stone-200 dark:border-zinc-800 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-teal-700 dark:text-teal-400">
                      {h.filename} · Hal {h.page_number}
                    </span>
                    <span className="font-mono text-stone-500 dark:text-zinc-400">
                      RRF {h.hybrid_rrf_score.toFixed(4)} · Vec {h.vector_score.toFixed(3)} · BM25 {h.bm25_score.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-xs text-stone-700 dark:text-zinc-300 leading-relaxed">
                    {h.snippet}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Document Inventory Table */}
      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] overflow-hidden">
        <div className="px-4 py-3 border-b border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-[#161A22] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-zinc-300">
              Indexed Documents ({docs.length})
            </h3>
          </div>
        </div>
        {docs.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500 dark:text-zinc-400">
            No custom documents uploaded yet. Standard synthetic service catalog remains active as fallback.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Document</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5 text-right">Pages</th>
                <th className="px-4 py-2.5 text-right">Chunks</th>
                <th className="px-4 py-2.5">Embedding</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-zinc-800/80">
              {docs.map((d) => (
                <tr key={d.doc_id}>
                  <td className="px-4 py-2.5 font-medium">{d.filename}</td>
                  <td className="px-4 py-2.5 uppercase font-mono text-[11px] text-stone-500 dark:text-zinc-400">
                    {d.source_type}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.page_count}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.chunk_count}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded-full bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-2 py-0.5 text-[10px] font-medium text-teal-800 dark:text-teal-300">
                      {d.embedding_mode} ({d.embedding_dim}d)
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(d.doc_id)}
                      className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline text-[11px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
