"use client";

import { useCallback, useEffect, useState } from "react";
import { FileUp, Search, Trash2 } from "lucide-react";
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
    await refresh();
  };

  const handleHitTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setFeedback(null);
    try {
      setHits(await searchKBDocuments(query.trim(), session, 6));
    } catch (err) {
      setFeedback({ type: "err", text: err instanceof Error ? err.message : "Search failed" });
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Top Bar */}
      <div className="h-12 shrink-0 px-6 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between gap-4 bg-white dark:bg-[#0E1116]">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-sm font-semibold tracking-tight">Knowledge Base</h1>
          <span className="text-xs text-[#5C6270] dark:text-[#8C95A6] truncate">
            {session ? `Private workspace (${session.email})` : "Public demo sandbox"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={embeddingMode}
            onChange={(e) => setEmbeddingMode(e.target.value as "local_free" | "byok_api")}
            className="rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-2.5 py-1 text-xs"
          >
            <option value="local_free">Embedding: Local Free (0 Cost)</option>
            <option value="byok_api">Embedding: BYOK API Vector</option>
          </select>
          {embeddingMode === "byok_api" && (
            <select
              value={apiProvider}
              onChange={(e) => setApiProvider(e.target.value as "gemini" | "openai")}
              className="rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-2 py-1 text-xs"
            >
              <option value="gemini">Gemini</option>
              <option value="openai">OpenAI</option>
            </select>
          )}
          <label className="inline-flex items-center gap-1.5 rounded-md bg-teal-600 hover:bg-teal-700 px-3 py-1.5 text-xs font-medium text-white cursor-pointer transition">
            <FileUp className="h-3.5 w-3.5" />
            {uploading ? "Indexing..." : "Add Document"}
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
          className={`px-6 py-2 text-xs border-b border-[#E6E4DE] dark:border-[#1D222B] ${
            feedback.type === "err"
              ? "text-rose-700 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/20"
              : "text-teal-800 dark:text-teal-300 bg-teal-50/70 dark:bg-teal-950/20"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Dify-Style 2-Pane Split: Left = Document Table | Right = Hit Testing Inspector */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Documents Inventory */}
        <div className="lg:w-[56%] flex flex-col border-b lg:border-b-0 lg:border-r border-[#E6E4DE] dark:border-[#1D222B] overflow-y-auto bg-white dark:bg-[#0E1116]">
          <div className="px-6 py-3 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between text-xs">
            <span className="font-medium">Indexed Sources ({docs.length})</span>
            {!session && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="text-teal-700 dark:text-teal-400 hover:underline"
              >
                Sign in for isolated private KB
              </button>
            )}
          </div>

          {docs.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
              <p className="text-sm font-medium">No custom documents indexed yet</p>
              <p className="text-xs text-[#5C6270] dark:text-[#8C95A6] mt-1 max-w-sm">
                Upload PDF playbooks, DOCX rate cards, SLA standards, or sanitized proposals. Every chunk is automatically cited during Solution Studio analysis.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E4DE] dark:border-[#1D222B] text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                <tr>
                  <th className="px-6 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium text-right">Pages</th>
                  <th className="px-3 py-2.5 font-medium text-right">Chunks</th>
                  <th className="px-3 py-2.5 font-medium">Engine</th>
                  <th className="px-6 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E4DE]/70 dark:divide-[#1D222B]/80">
                {docs.map((d) => (
                  <tr key={d.doc_id} className="hover:bg-stone-50/70 dark:hover:bg-white/[0.02]">
                    <td className="px-6 py-3 font-medium truncate max-w-[240px]">
                      {d.filename}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#5C6270] dark:text-[#8C95A6]">
                      {d.page_count}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {d.chunk_count}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-teal-700 dark:text-teal-400">
                      {d.embedding_mode} ({d.embedding_dim}d)
                    </td>
                    <td className="px-6 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDelete(d.doc_id)}
                        className="text-[#5C6270] hover:text-rose-600 dark:text-[#8C95A6] dark:hover:text-rose-400"
                        aria-label="Delete document"
                      >
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Right: Dify-Style Retrieval Hit Testing Pane */}
        <div className="lg:w-[44%] flex flex-col overflow-y-auto bg-[#FAF9F6] dark:bg-[#090B0E]">
          <div className="px-6 py-3 border-b border-[#E6E4DE] dark:border-[#1D222B]">
            <h2 className="text-xs font-semibold">Retrieval Hit Testing</h2>
            <p className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
              Inspect Hybrid BM25 + Vector RRF recall before generating proposals
            </p>
          </div>

          <form
            onSubmit={handleHitTest}
            className="p-5 border-b border-[#E6E4DE] dark:border-[#1D222B] space-y-2.5"
          >
            <textarea
              rows={3}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter source query (e.g. 'persyaratan OJK Sovereign Cloud dan SLA GPU')..."
              className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-white dark:bg-[#0E1116] p-2.5 text-xs focus:outline-none focus:border-teal-600"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 dark:bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40 transition"
              >
                <Search className="h-3.5 w-3.5" />
                {searching ? "Testing..." : "Run Hit Test"}
              </button>
            </div>
          </form>

          <div className="flex-1 divide-y divide-[#E6E4DE] dark:divide-[#1D222B]">
            {hits.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#5C6270] dark:text-[#8C95A6]">
                Matching chunks and Hybrid RRF scores will appear here.
              </div>
            ) : (
              hits.map((h) => (
                <div key={h.chunk_id} className="px-6 py-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-teal-700 dark:text-teal-400">
                      {h.filename} · Hal {h.page_number}
                    </span>
                    <span className="font-mono text-[#5C6270] dark:text-[#8C95A6]">
                      RRF {h.hybrid_rrf_score.toFixed(4)}
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[#E6E4DE] dark:bg-[#1D222B] overflow-hidden">
                    <div
                      className="h-full bg-teal-600"
                      style={{ width: `${Math.min(100, Math.max(15, h.vector_score * 100))}%` }}
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#B4BAC6]">
                    {h.snippet}
                  </p>
                  <div className="text-[10px] font-mono text-[#5C6270] dark:text-[#8C95A6]">
                    Vector {h.vector_score.toFixed(3)} · BM25 {h.bm25_score.toFixed(2)} · {h.embedding_mode}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
