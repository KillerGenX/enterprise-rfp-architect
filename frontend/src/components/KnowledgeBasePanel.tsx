"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Database, FileUp, Search, Trash2 } from "lucide-react";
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
import { BentoCard, TactileButton } from "@/components/ui/MotionPrimitives";

interface KnowledgeBasePanelProps {
  session: AuthSession | null;
  onOpenAuth: () => void;
}

export function KnowledgeBasePanel({
  session,
  onOpenAuth,
}: KnowledgeBasePanelProps) {
  const [docs, setDocs] = useState<KBDocumentSummary[]>([]);
  const [embeddingMode, setEmbeddingMode] = useState<"local_free" | "byok_api">("local_free");
  const [apiProvider, setApiProvider] = useState<"gemini" | "openai">("gemini");
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<KBCitationHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listKBDocuments(session));
    } catch {
      // offline
    }
  }, [session]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFeedback(null);
    try {
      const created = await uploadKBDocument(file, embeddingMode, apiProvider, session);
      setFeedback({
        type: "ok",
        text: `Indexed "${created.filename}" (${created.chunk_count} chunks · ${created.embedding_mode} · ${created.embedding_dim}d).`,
      });
      await refresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Upload failed",
      });
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleDelete = async (docId: string) => {
    await deleteKBDocument(docId, session);
    setFeedback({ type: "ok", text: "Document removed from your Knowledge Base." });
    await refresh();
  };

  const handleHitTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setFeedback(null);
    try {
      const results = await searchKBDocuments(query.trim(), session, 6);
      setHits(results);
      setFeedback({
        type: "ok",
        text:
          results.length > 0
            ? `Found ${results.length} matching chunk(s) across your Knowledge Base.`
            : `No matching chunks found for "${query.trim()}". Upload relevant PDF/DOCX docs first.`,
      });
    } catch (err) {
      setFeedback({ type: "err", text: err instanceof Error ? err.message : "Search failed" });
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Knowledge Base (RAG)</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Upload reference PDFs, playbooks, or SLA guides. Supports both Local Free (0 Cost) and BYOK API embeddings with live Hit Testing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={embeddingMode}
            onChange={(e) => setEmbeddingMode(e.target.value as "local_free" | "byok_api")}
            className="rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2 text-xs font-medium"
          >
            <option value="local_free">Embedding: Local Free (0 Cost)</option>
            <option value="byok_api">Embedding: BYOK API Vector</option>
          </select>
          {embeddingMode === "byok_api" && (
            <select
              value={apiProvider}
              onChange={(e) => setApiProvider(e.target.value as "gemini" | "openai")}
              className="rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2 text-xs font-medium"
            >
              <option value="gemini">Gemini</option>
              <option value="openai">OpenAI</option>
            </select>
          )}
          <label className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer transition shadow-xs">
            <FileUp className="h-4 w-4" />
            {uploading ? "Indexing..." : "Upload Reference"}
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv"
              disabled={uploading}
              onChange={handleUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs flex items-center gap-2 border ${
            feedback.type === "err"
              ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
              : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {feedback.text}
        </div>
      )}

      {/* Clean 2-Column Dify Bento Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <BentoCard className="lg:col-span-7 overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-100 dark:border-[#262626] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-semibold">Indexed Documents ({docs.length})</h2>
            </div>
            {!session && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="text-xs font-medium text-emerald-600 hover:underline cursor-pointer"
              >
                Sign in for isolated private KB
              </button>
            )}
          </div>

          {docs.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-500">
              No custom documents uploaded yet. Upload PDF/DOCX/MD files to ground proposals in your own enterprise library.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-100 dark:border-[#262626] text-[11px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-6 py-3">Document</th>
                  <th className="px-3 py-3 text-right">Pages</th>
                  <th className="px-3 py-3 text-right">Chunks</th>
                  <th className="px-3 py-3">Engine</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-[#262626]">
                {docs.map((d) => (
                  <tr key={d.doc_id} className="hover:bg-zinc-50/70 dark:hover:bg-[#222]">
                    <td className="px-6 py-3.5 font-semibold">{d.filename}</td>
                    <td className="px-3 py-3.5 text-right font-mono">{d.page_count}</td>
                    <td className="px-3 py-3.5 text-right font-mono">{d.chunk_count}</td>
                    <td className="px-3 py-3.5">
                      <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[10px] font-mono font-semibold">
                        {d.embedding_mode}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDelete(d.doc_id)}
                        className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </BentoCard>

        <BentoCard className="lg:col-span-5 p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold">Retrieval Hit Testing</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Verify chunk recall scores (Hybrid BM25 + Vector RRF) directly.
            </p>
          </div>
          <form onSubmit={handleHitTest} className="space-y-3">
            <textarea
              rows={3}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. standar OJK Sovereign Cloud & SLA GPU..."
              className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-zinc-50/50 dark:bg-[#151515] p-3 text-xs focus:outline-none focus:border-emerald-500"
            />
            <div className="flex justify-end">
              <TactileButton
                type="submit"
                variant="dark"
                pill
                disabled={searching || !query.trim()}
              >
                <Search className="h-3.5 w-3.5" />
                {searching ? "Testing..." : "Run Hit Test"}
              </TactileButton>
            </div>
          </form>

          <div className="space-y-3 pt-2">
            {hits.map((h) => (
              <div
                key={h.chunk_id}
                className="rounded-xl border border-zinc-200 dark:border-[#2A2A2A] p-3.5 space-y-1.5"
              >
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {h.filename} · p.{h.page_number}
                  </span>
                  <span className="text-zinc-500">RRF {h.hybrid_rrf_score.toFixed(4)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.min(100, Math.max(18, h.vector_score * 100))}%` }}
                  />
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  {h.snippet}
                </p>
              </div>
            ))}
          </div>
        </BentoCard>
      </div>
    </div>
  );
}
