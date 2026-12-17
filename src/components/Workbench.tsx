"use client";

import { useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileText,
  Filter,
  Loader2,
  Play,
  Printer,
  Scale,
  Upload,
} from "lucide-react";
import { BANDS, REAL_DOUBT, SMALL_DOUBT } from "@/lib/engine/config";
import { recomputeResult } from "@/lib/engine";
import type { AnalysisResult } from "@/lib/engine/types";
import { buildImpeachmentMemo } from "@/lib/exportMemo";
import { CoveragePanel } from "./CoveragePanel";
import { DismissedPanel } from "./DismissedPanel";
import { IssueCard, type LogicOverrideAction } from "./IssueCard";
import { TimelineView } from "./TimelineView";
import { type HighlightTarget, TranscriptPane } from "./TranscriptPane";

export interface SampleSummary {
  id: string;
  title: string;
  subtitle: string;
  earlier: string;
  later: string;
}

interface WorkbenchProps {
  initialResult: AnalysisResult;
  samples: SampleSummary[];
  hasApiKey: boolean;
  providerLabels: string[];
}

type TabId = "findings" | "timeline" | "coverage" | "dismissed" | "review";

export function Workbench({
  initialResult,
  samples,
  hasApiKey,
  providerLabels,
}: WorkbenchProps) {
  const [selectedCase, setSelectedCase] = useState<string>(samples[0]?.id ?? "custom");
  const [earlierText, setEarlierText] = useState<string>(samples[0]?.earlier ?? initialResult.earlier.raw);
  const [laterText, setLaterText] = useState<string>(samples[0]?.later ?? initialResult.later.raw);
  const [transcriptMode, setTranscriptMode] = useState<"reader" | "edit">("reader");
  const [result, setResult] = useState<AnalysisResult>(initialResult);
  const [baselineResult, setBaselineResult] = useState<AnalysisResult>(initialResult);
  const [overrides, setOverrides] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>("findings");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "DIRECT" | "INFERENTIAL">("ALL");
  const [preferLive, setPreferLive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [showMethod, setShowMethod] = useState<boolean>(false);
  const [highlights, setHighlights] = useState<{
    earlier: HighlightTarget | null;
    later: HighlightTarget | null;
  }>({ earlier: null, later: null });

  async function runAnalysis(eText = earlierText, lText = laterText, live = preferLive) {
    setLoading(true);
    setProgressMsg("Connecting to analysis pipeline…");
    setError(null);
    setHighlights({ earlier: null, later: null });
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({ earlier: eText, later: lText, preferLive: live }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Analysis failed.");
          return;
        }
        const finalRes = data as AnalysisResult;
        setResult(finalRes);
        setBaselineResult(finalRes);
        setOverrides([]);
        setTranscriptMode("reader");
        setActiveTab("findings");
        setTypeFilter("ALL");
        return;
      }

      // Parse Server-Sent Events progress stream
      const reader = res.body?.getReader();
      if (!reader) throw new Error("Empty response stream.");
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const chunk of parts) {
          const eventLine = chunk.split("\n").find((l) => l.startsWith("event: "));
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!eventLine || !dataLine) continue;
          const event = eventLine.slice(7).trim();
          const payload = JSON.parse(dataLine.slice(6));
          if (event === "progress") {
            setProgressMsg(payload.detail ?? payload.stage);
          } else if (event === "error") {
            setError(payload.error ?? "Analysis failed.");
          } else if (event === "result") {
            const finalRes = payload as AnalysisResult;
            setResult(finalRes);
            setBaselineResult(finalRes);
            setOverrides([]);
            setTranscriptMode("reader");
            setActiveTab("findings");
            setTypeFilter("ALL");
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error during analysis.");
    } finally {
      setLoading(false);
      setProgressMsg(null);
    }
  }

  function handleLogicOverride(action: LogicOverrideAction) {
    if (!result.alignment) return;
    const nextClaims = { ...result.claims };
    const nextRelations = result.alignment.relations.map((r) => ({ ...r }));

    if (action.type === "flip_answer" && action.claimId && nextClaims[action.claimId]) {
      const c = nextClaims[action.claimId];
      if (c.answer === "yes" || c.answer === "no") {
        nextClaims[action.claimId] = { ...c, answer: c.answer === "yes" ? "no" : "yes" };
      }
    } else if (action.type === "flip_basis") {
      for (const r of nextRelations) {
        const matches =
          (r.from === action.earlierId && r.to === action.laterId) ||
          (r.from === action.laterId && r.to === action.earlierId);
        if (matches) r.basis = r.basis === "lexical" ? "world" : "lexical";
      }
    } else if (action.type === "flip_direction") {
      for (const r of nextRelations) {
        const matches =
          (r.from === action.earlierId && r.to === action.laterId) ||
          (r.from === action.laterId && r.to === action.earlierId);
        if (matches) {
          const tmp = r.from;
          r.from = r.to;
          r.to = tmp;
        }
      }
    }

    const recomputed = recomputeResult(result, nextClaims, {
      ...result.alignment,
      relations: nextRelations,
    });
    setResult(recomputed);
    setOverrides((prev) => [...prev, action.description]);
  }

  function handleCaseSelect(caseId: string) {
    setSelectedCase(caseId);
    setError(null);
    if (caseId === "custom") {
      setTranscriptMode("edit");
      return;
    }
    const found = samples.find((s) => s.id === caseId);
    if (found) {
      setEarlierText(found.earlier);
      setLaterText(found.later);
      void runAnalysis(found.earlier, found.later, preferLive);
    }
  }

  function handleFileUpload(side: "earlier" | "later", file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? "");
      if (side === "earlier") setEarlierText(content);
      else setLaterText(content);
      setSelectedCase("custom");
      setTranscriptMode("edit");
    };
    reader.readAsText(file);
  }

  function handleCopyMemo() {
    const md = buildImpeachmentMemo(result, overrides);
    navigator.clipboard.writeText(md).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function handleDownloadMemo() {
    const md = buildImpeachmentMemo(result, overrides);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (result.earlier.witness ?? "deposition").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.href = url;
    a.download = `impeachment-memo-${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredIssues = result.issues.filter((i) =>
    typeFilter === "ALL" ? true : i.type === typeFilter,
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 border-b border-[#e6e2da] bg-white/95 backdrop-blur no-print">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#141b2d] text-white shadow-xs">
              <Scale className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="font-serif-legal text-base font-bold tracking-tight text-slate-900 sm:text-lg leading-tight">
                Deposition Contradiction Detector
              </h1>
              <p className="text-[11px] text-slate-500">
                LLM reads · Deterministic code classifies &amp; scores
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Case Switcher */}
            <select
              aria-label="Select sample case"
              value={selectedCase}
              onChange={(e) => handleCaseSelect(e.target.value)}
              className="rounded-lg border border-[#dcd7cd] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-500 focus:outline-none"
            >
              {samples.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
              <option value="custom">Custom transcripts…</option>
            </select>

            {/* Mode indicator */}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border ${
                result.meta.mode === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
              title={result.meta.replayNote ?? undefined}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  result.meta.mode === "live" ? "bg-emerald-600" : "bg-slate-500"
                }`}
              />
              {result.meta.mode === "live"
                ? `Live · ${result.meta.providers[0]}`
                : hasApiKey
                  ? "Reference Replay"
                  : "Reference Replay (no API key)"}
            </span>

            {/* Methodology toggle */}
            <button
              type="button"
              onClick={() => setShowMethod((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcd7cd] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Scoring Logic</span>
            </button>

            {/* Export buttons */}
            <button
              type="button"
              onClick={handleCopyMemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcd7cd] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Copy Impeachment Memo as Markdown"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
              <span className="hidden md:inline">{copied ? "Copied" : "Copy Memo"}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcd7cd] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Download Impeachment Memo (.md)"
            >
              <Download className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcd7cd] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Print / Save PDF"
            >
              <Printer className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Collapsible Scoring Methodology Strip */}
        {showMethod && (
          <div className="border-t border-[#ece8e0] bg-[#fcfbf8] px-4 py-3 sm:px-6">
            <div className="mx-auto max-w-[1440px] grid grid-cols-1 gap-3 text-xs text-slate-700 md:grid-cols-3">
              <div>
                <p className="font-semibold text-slate-900 mb-1">1. Type = Provenance of the Conflict</p>
                <p className="leading-relaxed">
                  <strong className="text-rose-800">DIRECT</strong> follows from word meaning alone with no record-anchored innocent reading.{" "}
                  <strong className="text-amber-900">INFERENTIAL</strong> needs a world-knowledge premise or faces a record-anchored explanation.{" "}
                  <strong>FALSE POSITIVE</strong> is compatible under default reading or pragmatic halos.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 mb-1">2. Deterministic Score = D × C × R × G</p>
                <p className="leading-relaxed">
                  Zero LLM numbers. Every penalty is one of two sizes: small doubt <code className="font-mono">×{SMALL_DOUBT}</code>, real doubt{" "}
                  <code className="font-mono">×{REAL_DOUBT}</code>. Bands: High ≥ {BANDS.high}, Medium {BANDS.medium}–{BANDS.high - 1}, Low &lt; {BANDS.medium}.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 mb-1">3. Pragmatic Halo Rule (Lasersohn / Krifka)</p>
                <p className="leading-relaxed">
                  Halo = ½ granularity of the stated value: round hour (±30m), half-hour (±15m), quarter (±7.5m), 5-min mark (±2.5m). Residual{" "}
                  <code className="font-mono">R = 1 − (halo₁+halo₂)/gap</code>. If R ≤ 0, dismissed as <code className="font-mono">TOLERANCE</code>.
                </p>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        {/* Replay / Info Banner */}
        {result.meta.replayNote && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6e2da] bg-white px-4 py-2.5 text-xs text-slate-600 no-print">
            <span>{result.meta.replayNote}</span>
            {hasApiKey && (
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferLive}
                  onChange={(e) => setPreferLive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Force live re-extraction ({providerLabels[0]})
              </label>
            )}
          </div>
        )}

        {loading && progressMsg && (
          <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs text-slate-700 shadow-xs no-print">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-700 shrink-0" />
            <span className="font-medium">{progressMsg}</span>
          </div>
        )}

        {overrides.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-950 no-print">
            <div>
              <span className="font-semibold">Attorney-verified overrides active ({overrides.length}): </span>
              <span>{overrides[overrides.length - 1]}</span>
              <span className="ml-1.5 text-indigo-700">(Recomputed deterministically in browser — zero LLM calls)</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setResult(baselineResult);
                setOverrides([]);
              }}
              className="rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
            >
              Reset AI Baseline
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" />
            <div>
              <p className="font-semibold">Unable to complete analysis</p>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {/* Two-Column Split Workspace */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* LEFT COLUMN: Source Transcripts (5 cols on lg) */}
          <section className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-2 no-print">
              <div className="inline-flex rounded-lg border border-[#dcd7cd] bg-white p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setTranscriptMode("reader")}
                  className={`rounded-md px-3 py-1 transition-colors ${
                    transcriptMode === "reader"
                      ? "bg-[#141b2d] text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Annotated Reader
                </button>
                <button
                  type="button"
                  onClick={() => setTranscriptMode("edit")}
                  className={`rounded-md px-3 py-1 transition-colors ${
                    transcriptMode === "edit"
                      ? "bg-[#141b2d] text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Edit / Upload
                </button>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void runAnalysis(earlierText, laterText, preferLive)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#141b2d] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50 transition-colors"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                {loading ? "Analyzing…" : "Analyze Transcripts"}
              </button>
            </div>

            {transcriptMode === "reader" ? (
              <div className="space-y-3">
                <TranscriptPane
                  transcript={result.earlier}
                  badgeLabel="Dep. I"
                  highlight={highlights.earlier}
                />
                <TranscriptPane
                  transcript={result.later}
                  badgeLabel="Dep. II"
                  highlight={highlights.later}
                />
                <p className="text-[11px] text-slate-400 px-1 no-print">
                  Tip: Click any quote pair on the right to highlight and jump to both source passages.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-[#e6e2da] bg-white p-3.5 shadow-xs">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-slate-500" />
                      Transcript I (Earlier)
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                      <Upload className="h-3 w-3" />
                      Upload .txt
                      <input
                        type="file"
                        accept=".txt,.md"
                        className="hidden"
                        onChange={(e) => handleFileUpload("earlier", e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                  <textarea
                    value={earlierText}
                    onChange={(e) => {
                      setEarlierText(e.target.value);
                      setSelectedCase("custom");
                    }}
                    rows={11}
                    placeholder="Deposition of Witness — March 14, 2023&#10;&#10;Q: ...&#10;A: ..."
                    className="w-full rounded-lg border border-[#e6e2da] bg-[#faf9f6] p-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-slate-500 focus:outline-none"
                  />
                </div>

                <div className="rounded-xl border border-[#e6e2da] bg-white p-3.5 shadow-xs">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-slate-500" />
                      Transcript II (Later)
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                      <Upload className="h-3 w-3" />
                      Upload .txt
                      <input
                        type="file"
                        accept=".txt,.md"
                        className="hidden"
                        onChange={(e) => handleFileUpload("later", e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                  <textarea
                    value={laterText}
                    onChange={(e) => {
                      setLaterText(e.target.value);
                      setSelectedCase("custom");
                    }}
                    rows={11}
                    placeholder="Deposition of Witness — September 9, 2023&#10;&#10;Q: ...&#10;A: ..."
                    className="w-full rounded-lg border border-[#e6e2da] bg-[#faf9f6] p-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-slate-500 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </section>

          {/* RIGHT COLUMN: Impeachment Findings & Audit Tabs (7 cols on lg) */}
          <section className="lg:col-span-7 space-y-4">
            {/* Summary Metric Strip */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("findings");
                  setTypeFilter("DIRECT");
                }}
                className="rounded-xl border border-rose-200/80 bg-white p-3 text-left shadow-xs hover:border-rose-400 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">Direct</div>
                <div className="mt-1 font-serif-legal text-2xl font-bold text-slate-900">{result.counts.direct}</div>
                <div className="text-[11px] text-slate-500">Lexical conflict</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("findings");
                  setTypeFilter("INFERENTIAL");
                }}
                className="rounded-xl border border-amber-200/80 bg-white p-3 text-left shadow-xs hover:border-amber-400 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">Inferential</div>
                <div className="mt-1 font-serif-legal text-2xl font-bold text-slate-900">{result.counts.inferential}</div>
                <div className="text-[11px] text-slate-500">Needs bridge premise</div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("dismissed")}
                className="rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xs hover:border-slate-400 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">Dismissed</div>
                <div className="mt-1 font-serif-legal text-2xl font-bold text-slate-900">{result.counts.dismissed}</div>
                <div className="text-[11px] text-slate-500">False positives filtered</div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("review")}
                className="rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xs hover:border-slate-400 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">Review</div>
                <div className="mt-1 font-serif-legal text-2xl font-bold text-slate-900">{result.counts.review}</div>
                <div className="text-[11px] text-slate-500">Fail-safe queue</div>
              </button>
            </div>

            {/* Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6e2da] pb-2 no-print">
              <nav className="flex flex-wrap gap-1" aria-label="Analysis views">
                {(
                  [
                    ["findings", `Findings (${result.issues.length})`],
                    ["timeline", "Timeline"],
                    ["coverage", "Coverage"],
                    ["dismissed", `Dismissed (${result.counts.dismissed})`],
                    ["review", `Review (${result.counts.review})`],
                  ] as [TabId, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      if (id === "findings") setTypeFilter("ALL");
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === id
                        ? "bg-[#141b2d] text-white"
                        : "text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              {activeTab === "findings" && result.issues.length > 0 && (
                <div className="flex items-center gap-1 text-[11px]">
                  <Filter className="h-3 w-3 text-slate-400 mr-0.5" />
                  {(["ALL", "DIRECT", "INFERENTIAL"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTypeFilter(f)}
                      className={`rounded px-2 py-0.5 font-medium transition-colors ${
                        typeFilter === f
                          ? "bg-slate-800 text-white"
                          : "text-slate-600 hover:bg-slate-200/70"
                      }`}
                    >
                      {f === "ALL" ? "All" : f === "DIRECT" ? "Direct" : "Inferential"}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Tab Content */}
            {activeTab === "findings" && (
              <div className="space-y-3.5">
                {filteredIssues.length === 0 ? (
                  <div className="rounded-xl border border-[#e6e2da] bg-white p-8 text-center text-sm text-slate-500">
                    No {typeFilter === "ALL" ? "" : typeFilter.toLowerCase() + " "}contradictions found.
                  </div>
                ) : (
                  filteredIssues.map((issue) => (
                    <IssueCard
                      key={issue.id}
                      issue={issue}
                      claims={result.claims}
                      earlier={result.earlier}
                      later={result.later}
                      onHighlight={(eT, lT) => {
                        setTranscriptMode("reader");
                        setHighlights({ earlier: eT, later: lT });
                      }}
                      onOverride={handleLogicOverride}
                    />
                  ))
                )}
              </div>
            )}

            {activeTab === "timeline" && (
              <TimelineView
                result={result}
                onHighlight={(t) => {
                  setTranscriptMode("reader");
                  setHighlights(
                    t.side === "earlier"
                      ? { earlier: t, later: null }
                      : { earlier: null, later: t },
                  );
                }}
              />
            )}

            {activeTab === "coverage" && <CoveragePanel result={result} />}

            {activeTab === "dismissed" && (
              <DismissedPanel
                result={result}
                onHighlight={(eT, lT) => {
                  setTranscriptMode("reader");
                  setHighlights({ earlier: eT, later: lT });
                }}
              />
            )}

            {activeTab === "review" && (
              <div className="space-y-3">
                {result.review.length === 0 ? (
                  <div className="rounded-xl border border-emerald-200/70 bg-white p-6 text-center">
                    <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-600 mb-2" />
                    <p className="text-sm font-semibold text-slate-900">Review queue is clear</p>
                    <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                      Every extracted quote matched the transcripts verbatim, both extraction passes agreed, and no unresolved cross-check flags remain.
                    </p>
                  </div>
                ) : (
                  result.review.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-amber-200 bg-white p-4 shadow-xs text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-block rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                          {r.kind}
                        </span>
                        {r.kind === "VERIFY_DIRECTION" && r.relationPair && (
                          <button
                            type="button"
                            onClick={() => {
                              handleLogicOverride({
                                type: "flip_direction",
                                earlierId: r.relationPair!.earlierId,
                                laterId: r.relationPair!.laterId,
                                description: `Flipped ENTAILS arrow between ${r.relationPair!.earlierId} and ${r.relationPair!.laterId} from Review lane`,
                              });
                              setActiveTab("findings");
                            }}
                            className="rounded-md bg-[#141b2d] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Flip Entailment Arrow &amp; Recompute
                          </button>
                        )}
                      </div>
                      <p className="text-slate-800 leading-relaxed">{r.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Footer Disclaimer */}
      <footer className="border-t border-[#e6e2da] bg-white px-4 py-3 text-center text-[11px] text-slate-500">
        Decision support only — not legal advice. Every finding cites verbatim Q&amp;A turns; verify against the certified court reporter transcript before use in court.
      </footer>
    </div>
  );
}
