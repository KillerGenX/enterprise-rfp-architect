"use client";

import React, { useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Copy,
  Check,
  Upload,
  Loader2,
  X,
  FileText,
  Plus,
} from "lucide-react";
import type { ProjectRecord, RfpAnalysisResult, RiskItem } from "@/lib/types";
import { EXECUTIVE_SPRING } from "@/components/ui/MotionPrimitives";

interface AanwijzingWarRoomProps {
  project: ProjectRecord;
  analysis: RfpAnalysisResult | null;
  ingesting: boolean;
  onUploadFiles: (files: FileList | null) => Promise<void>;
  onAddNote: (title: string, body: string) => Promise<boolean>;
  notify: (type: "success" | "error" | "info", msg: string) => void;
}

const RISK_CATEGORIES: Array<RiskItem["category"]> = [
  "Technical",
  "Security/Compliance",
  "Delivery",
  "Commercial",
];

const RISK_SEVERITIES: Array<RiskItem["severity"]> = ["High", "Medium", "Low"];

function sevStyle(sev: "High" | "Medium" | "Low"): {
  fg: string;
  bg: string;
  dot: string;
} {
  if (sev === "High") {
    return {
      fg: "var(--status-danger)",
      bg: "var(--status-danger-bg)",
      dot: "var(--status-danger)",
    };
  }
  if (sev === "Medium") {
    return {
      fg: "var(--status-warn)",
      bg: "var(--status-warn-bg)",
      dot: "var(--status-warn)",
    };
  }
  return {
    fg: "var(--text-secondary)",
    bg: "var(--bg-subtle)",
    dot: "var(--text-muted)",
  };
}

export default function AanwijzingWarRoom({
  project,
  analysis,
  ingesting,
  onUploadFiles,
  onAddNote,
  notify,
}: AanwijzingWarRoomProps) {
  const risks = analysis?.risk_register || [];
  const questions = analysis?.aanwijzing_questions || [];

  const [riskFilter, setRiskFilter] = useState<{
    category: RiskItem["category"];
    severity: RiskItem["severity"];
  } | null>(null);
  const [selectedQIds, setSelectedQIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPack, setCopiedPack] = useState(false);

  const [noteTitle, setNoteTitle] = useState("Email / Field Note");
  const [noteBody, setNoteBody] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const matrixCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of risks) {
      const key = `${r.category}::${r.severity}`;
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [risks]);

  const filteredRisks = useMemo(() => {
    if (!riskFilter) return risks;
    return risks.filter(
      (r) =>
        r.category === riskFilter.category && r.severity === riskFilter.severity
    );
  }, [risks, riskFilter]);

  const toggleCell = (
    category: RiskItem["category"],
    severity: RiskItem["severity"]
  ) => {
    if (
      riskFilter &&
      riskFilter.category === category &&
      riskFilter.severity === severity
    ) {
      setRiskFilter(null);
    } else {
      setRiskFilter({ category, severity });
    }
  };

  const toggleQuestion = (qId: string) => {
    setSelectedQIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const toggleAllQuestions = () => {
    if (selectedQIds.length === questions.length) {
      setSelectedQIds([]);
    } else {
      setSelectedQIds(questions.map((q) => q.q_id));
    }
  };

  const formatClarificationPack = (list: typeof questions) =>
    list
      .map(
        (q, i) =>
          `${i + 1}. [${q.q_id} · ${q.severity}] ${q.topic}\n` +
          `   Question: ${q.question_text}\n` +
          `   Risk if unclarified: ${q.risk_reason}\n` +
          `   Protective assumption: ${q.default_assumption}`
      )
      .join("\n\n");

  const handleCopyPack = async (onlySelected: boolean) => {
    const target = onlySelected
      ? questions.filter((q) => selectedQIds.includes(q.q_id))
      : questions;
    if (target.length === 0) return;

    const header =
      `Aanwijzing Clarification Pack — ${project.title}\n` +
      `Client: ${project.client_label || "Enterprise Client"}\n` +
      `Items: ${target.length}\n\n`;
    try {
      await navigator.clipboard.writeText(
        header + formatClarificationPack(target)
      );
      setCopiedPack(true);
      notify(
        "success",
        `Copied ${target.length} clarification item${target.length === 1 ? "" : "s"} for tender minutes.`
      );
      setTimeout(() => setCopiedPack(false), 1800);
    } catch {
      notify("error", "Clipboard unavailable.");
    }
  };

  const handleCopyAssumption = async (qId: string, assumption: string) => {
    try {
      await navigator.clipboard.writeText(assumption);
      setCopiedId(qId);
      notify("success", `Assumption for ${qId} copied.`);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      notify("error", "Clipboard unavailable.");
    }
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onAddNote(noteTitle, noteBody);
    if (ok) {
      setNoteBody("");
    }
  };

  const handleFilesChange = async (files: FileList | null) => {
    await onUploadFiles(files);
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="space-y-5 pb-16">
      {/* Interactive 4x3 Risk Matrix + Filtered Risk Register */}
      {analysis && (
        <div className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                Risk register matrix
              </h2>
              <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                {risks.length} risks
              </span>
            </div>

            {riskFilter && (
              <button
                type="button"
                onClick={() => setRiskFilter(null)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <span>
                  {riskFilter.category} · {riskFilter.severity}
                </span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* 4x3 Hairline Heatmap Table */}
            <div className="overflow-x-auto p-5 lg:col-span-5">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr>
                    <th className="pb-2.5 pr-3 text-left font-medium text-[var(--text-muted)]">
                      Category
                    </th>
                    {RISK_SEVERITIES.map((sev) => (
                      <th
                        key={sev}
                        className="w-[74px] pb-2.5 text-center font-medium text-[var(--text-muted)]"
                      >
                        {sev}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {RISK_CATEGORIES.map((cat) => (
                    <tr
                      key={cat}
                      className="border-t border-[var(--border-hairline)]"
                    >
                      <td className="py-2 pr-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                        {cat}
                      </td>
                      {RISK_SEVERITIES.map((sev) => {
                        const count = matrixCounts[`${cat}::${sev}`] || 0;
                        const active =
                          riskFilter?.category === cat &&
                          riskFilter?.severity === sev;
                        const tone = sevStyle(sev);

                        return (
                          <td key={sev} className="p-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => toggleCell(cat, sev)}
                              className={`flex h-9 w-full items-center justify-center rounded-lg border font-mono text-[12.5px] font-semibold tabular-nums cursor-pointer transition-all ${
                                active
                                  ? "border-[var(--cta-bg)] ring-1 ring-[var(--cta-bg)]"
                                  : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                              }`}
                              style={{
                                backgroundColor:
                                  count > 0 ? tone.bg : "var(--bg-app)",
                                color:
                                  count > 0 ? tone.fg : "var(--text-muted)",
                              }}
                              aria-label={`${cat} ${sev}: ${count} risks`}
                            >
                              {count}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[11.5px] text-[var(--text-muted)]">
                Select any matrix cell to isolate matching risks.
              </p>
            </div>

            {/* Filtered Risk List */}
            <div className="divide-y divide-[var(--border-hairline)] lg:col-span-7">
              {filteredRisks.length === 0 ? (
                <div className="px-5 py-10 text-center text-[12.5px] text-[var(--text-muted)]">
                  No risks recorded for this selection.
                </div>
              ) : (
                filteredRisks.map((r) => {
                  const tone = sevStyle(r.severity);
                  return (
                    <div key={r.risk_id} className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11.5px] font-semibold text-[var(--text-primary)]">
                            {r.risk_id}
                          </span>
                          <span className="text-[12px] text-[var(--text-muted)]">
                            {r.category}
                          </span>
                        </div>
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: tone.bg, color: tone.fg }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: tone.dot }}
                          />
                          {r.severity}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                        {r.description}
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-muted)]">
                          Mitigation:{" "}
                        </span>
                        {r.mitigation}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Aanwijzing Pre-Bid Clarification Split Cards */}
      {analysis && questions.length > 0 && (
        <div className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                Aanwijzing clarification pack
              </h2>
              <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                {questions.length} items
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleAllQuestions}
                className="btn-secondary inline-flex h-8 items-center rounded-lg px-2.5 text-[12px] font-medium cursor-pointer"
              >
                {selectedQIds.length === questions.length
                  ? "Deselect all"
                  : "Select all"}
              </button>
              <button
                type="button"
                onClick={() => handleCopyPack(false)}
                className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium cursor-pointer"
              >
                {copiedPack ? (
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedPack ? "Copied" : "Copy all"}
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {questions.map((q) => {
              const checked = selectedQIds.includes(q.q_id);
              const tone = sevStyle(q.severity);
              return (
                <div
                  key={q.q_id}
                  className={`grid grid-cols-1 gap-4 px-5 py-4 transition-colors lg:grid-cols-12 ${
                    checked ? "bg-[var(--accent-soft)]/45" : ""
                  }`}
                >
                  {/* Left: Checkbox + Question */}
                  <div className="flex items-start gap-3 lg:col-span-7">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleQuestion(q.q_id)}
                      aria-label={`Select question ${q.q_id}`}
                      className="mt-1 h-4 w-4 shrink-0 rounded accent-[var(--cta-bg)] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                          {q.q_id}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-medium" style={{ color: tone.fg }}>
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: tone.dot }}
                          />
                          {q.severity}
                        </span>
                        <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {q.topic}
                        </span>
                      </div>

                      <p className="text-[13px] leading-relaxed text-[var(--text-primary)]">
                        “{q.question_text}”
                      </p>

                      <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                        <span className="font-medium text-[var(--text-secondary)]">
                          Risk if unresolved:{" "}
                        </span>
                        {q.risk_reason}
                      </p>
                    </div>
                  </div>

                  {/* Right: Protective Assumption */}
                  <div className="lg:col-span-5">
                    <div className="surface-recessed flex h-full flex-col justify-between gap-2 px-3.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                          Protective assumption
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyAssumption(q.q_id, q.default_assumption)
                          }
                          aria-label={`Copy protective assumption for ${q.q_id}`}
                          className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                        >
                          {copiedId === q.q_id ? (
                            <Check className="h-3 w-3 text-[var(--status-ok)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedId === q.q_id ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                        {q.default_assumption}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Add Sources & Architect Note Bar */}
      <div className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Project sources &amp; field notes
            </h2>
            <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
              {project.sources.length} files
            </span>
          </div>

          <div>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md"
              onChange={(e) => handleFilesChange(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={ingesting}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium cursor-pointer"
            >
              {ingesting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              Upload addendum / files
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Existing Sources */}
          <div className="divide-y divide-[var(--border-hairline)] lg:col-span-6">
            {project.sources.length === 0 ? (
              <div className="px-5 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                No source documents uploaded yet. Upload KAK, TOR, PDF, DOCX, PPTX, XLSX, or CSV files.
              </div>
            ) : (
              project.sources.map((s, i) => (
                <div key={i} className="flex items-start gap-3 px-5 py-3">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                        {s.filename || s.title || `Source #${i + 1}`}
                      </span>
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        {s.source_type || "doc"}
                      </span>
                    </div>
                    {s.excerpt && (
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[var(--text-muted)]">
                        {s.excerpt}
                      </p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Inline Architect Note Form */}
          <form
            onSubmit={handleSubmitNote}
            className="flex flex-col gap-2.5 p-5 lg:col-span-6"
          >
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              Log clarification answer or field note
            </div>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Note title (e.g. Aanwijzing Minutes)"
              className="input-field h-8 w-full px-3 text-[12.5px]"
            />
            <textarea
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Paste tender committee clarifications, addendum clauses, or email updates..."
              className="input-field w-full p-2.5 text-[12.5px] leading-relaxed"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-muted)]">
                Saved to project brief &amp; AI memory
              </span>
              <button
                type="submit"
                disabled={ingesting || noteBody.trim().length < 10}
                className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium cursor-pointer"
              >
                {ingesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Add note
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Floating 1-Click Copy Clarification Pack Action Bar */}
      <AnimatePresence>
        {selectedQIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={EXECUTIVE_SPRING}
            className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2"
          >
            <div className="glass-panel flex items-center gap-3 rounded-full px-4 py-2">
              <span className="text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                {selectedQIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => setSelectedQIds([])}
                className="text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleCopyPack(true)}
                className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium whitespace-nowrap cursor-pointer"
              >
                {copiedPack ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy clarification pack
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
