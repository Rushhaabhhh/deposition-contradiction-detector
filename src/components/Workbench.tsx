"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Download,
  KeyRound,
  Loader2,
  Pencil,
  Play,
  Printer,
  RotateCcw,
  Scale,
  Upload,
  X,
} from "lucide-react";
import { BANDS, REAL_DOUBT, recomputeResult, SMALL_DOUBT } from "@/lib/engine";
import type { AnalysisResult } from "@/lib/engine/types";
import { buildImpeachmentMemo } from "@/lib/exportMemo";
import type { SessionKeyOverride } from "@/lib/llm/providers";
import { ApiKeyDialog } from "./ApiKeyDialog";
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

type ViewId = "brief" | "dismissed" | "timeline" | "coverage" | "review";
type TranscriptView = "both" | "earlier" | "later" | "edit";

export function Workbench({
  initialResult,
  samples,
  hasApiKey,
  providerLabels,
}: WorkbenchProps) {
  const [selectedCase, setSelectedCase] = useState<string>(samples[0]?.id ?? "custom");
  const [earlierText, setEarlierText] = useState<string>(samples[0]?.earlier ?? initialResult.earlier.raw);
  const [laterText, setLaterText] = useState<string>(samples[0]?.later ?? initialResult.later.raw);
  const [transcriptView, setTranscriptView] = useState<TranscriptView>("both");
  const [result, setResult] = useState<AnalysisResult>(initialResult);
  const [baselineResult, setBaselineResult] = useState<AnalysisResult>(initialResult);
  const [overrides, setOverrides] = useState<string[]>([]);
  const [activeView, setActiveView] = useState<ViewId>("brief");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "DIRECT" | "INFERENTIAL">("ALL");
  const [preferLive, setPreferLive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [showMethod, setShowMethod] = useState<boolean>(false);
  const [apiModalOpen, setApiModalOpen] = useState<boolean>(false);
  const [sessionKey, setSessionKey] = useState<SessionKeyOverride | null>(null);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [dismissedByCounsel, setDismissedByCounsel] = useState<string[]>([]);
  const [highlights, setHighlights] = useState<{
    earlier: HighlightTarget | null;
    later: HighlightTarget | null;
  }>({ earlier: null, later: null });

  const abortRef = useRef<AbortController | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Restore last paid live analysis across accidental tab reload (tab-scoped sessionStorage only)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("dep_checker_last_v1");
      if (!saved) return;
      const parsed = JSON.parse(saved) as {
        selectedCase: string;
        earlierText: string;
        laterText: string;
        result: AnalysisResult;
      };
      if (parsed?.result?.meta?.mode === "live") {
        setSelectedCase(parsed.selectedCase);
        setEarlierText(parsed.earlierText);
        setLaterText(parsed.laterText);
        setResult(parsed.result);
        setBaselineResult(parsed.result);
      }
    } catch {
      // Ignore malformed session data
    }
  }, []);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  function cancelAnalysis() {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setProgressMsg(null);
  }

  async function runAnalysis(eText = earlierText, lText = laterText, live = preferLive) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setProgressMsg("Parsing depositions…");
    setError(null);
    setHighlights({ earlier: null, later: null });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    };
    if (sessionKey?.apiKey) {
      headers["x-session-provider"] = sessionKey.provider;
      headers["x-session-api-key"] = sessionKey.apiKey;
      if (sessionKey.model) headers["x-session-model"] = sessionKey.model;
    }

    const applyResult = (finalRes: AnalysisResult) => {
      setResult(finalRes);
      setBaselineResult(finalRes);
      setOverrides([]);
      setPinnedIds([]);
      setDismissedByCounsel([]);
      setTranscriptView("both");
      setActiveView("brief");
      setTypeFilter("ALL");
      if (finalRes.meta.mode === "live") {
        try {
          sessionStorage.setItem(
            "dep_checker_last_v1",
            JSON.stringify({ selectedCase, earlierText: eText, laterText: lText, result: finalRes }),
          );
        } catch {
          // Storage quota exceeded — non-fatal
        }
      }
    };

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({ earlier: eText, later: lText, preferLive: live || Boolean(sessionKey) }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Analysis failed.");
          return;
        }
        applyResult(data as AnalysisResult);
        return;
      }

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
            applyResult(payload as AnalysisResult);
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(err instanceof Error ? err.message : "Network error during analysis.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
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
      setTranscriptView("edit");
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
      setTranscriptView("edit");
    };
    reader.readAsText(file);
  }

  function handleCopyMemo() {
    navigator.clipboard.writeText(buildImpeachmentMemo(result, overrides, pinnedIds)).then(() => {
      setCopied(true);
      setMenuOpen(false);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function handleDownloadMemo() {
    const md = buildImpeachmentMemo(result, overrides, pinnedIds);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (result.earlier.witness ?? "deposition").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.href = url;
    a.download = `contradiction-report-${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
  }

  const isStale =
    earlierText.trim() !== result.earlier.raw.trim() || laterText.trim() !== result.later.raw.trim();

  const filteredIssues = result.issues
    .filter((i) => !dismissedByCounsel.includes(i.id))
    .filter((i) => (typeFilter === "ALL" ? true : i.type === typeFilter))
    .sort((a, b) => (pinnedIds.includes(b.id) ? 1 : 0) - (pinnedIds.includes(a.id) ? 1 : 0));

  const witnessName = result.earlier.witness ?? result.later.witness ?? "Witness Deposition";

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:overflow-hidden">
      {/* Clean Top Bar */}
      <header className="shrink-0 z-30 border-b border-[#e7e5df] bg-white/95 backdrop-blur-md no-print">
        <div className="mx-auto flex h-16 max-w-[1640px] items-center justify-between gap-4 px-5 sm:px-7">
          {/* Brand + Case Picker */}
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Scale className="h-4 w-4" />
            </div>
            <span className="hidden md:inline font-serif-legal text-lg font-semibold tracking-tight text-slate-900">
              Deposition Checker
            </span>
            <span className="hidden md:inline text-slate-300">/</span>

            <select
              aria-label="Select deposition case"
              value={selectedCase}
              onChange={(e) => handleCaseSelect(e.target.value)}
              className="max-w-[240px] sm:max-w-[400px] truncate rounded-lg border border-[#e7e5df] bg-[#fbfaf8] px-3 py-2 text-sm font-medium text-slate-800 hover:border-slate-300 focus:border-slate-400 focus:outline-none transition-colors"
            >
              {samples.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
              <option value="custom">Custom transcripts…</option>
            </select>
          </div>

          {/* Right controls */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setApiModalOpen(true)}
              title={
                sessionKey
                  ? `Session key active (${sessionKey.provider})`
                  : hasApiKey
                    ? `Server configured (${providerLabels[0]}). Click to override for this tab.`
                    : "Configure an in-app session-only API key to analyze custom transcripts live."
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                sessionKey || hasApiKey
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50"
                  : "border-[#e7e5df] bg-[#fbfaf8] text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {sessionKey
                  ? `Key: ${sessionKey.provider}`
                  : result.meta.mode === "live"
                    ? `Live · ${result.meta.providers[0].split(" ")[0]}`
                    : hasApiKey
                      ? "API Ready"
                      : "API Key"}
              </span>
            </button>

            {copied && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 animate-fade-up">
                <Check className="h-3.5 w-3.5" /> Copied
              </span>
            )}

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#e7e5df] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:border-slate-300 hover:text-slate-900 transition-colors"
              >
                <span>Export &amp; Tools</span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[#e7e5df] bg-white p-1.5 shadow-xl animate-fade-up">
                  <button
                    type="button"
                    onClick={handleCopyMemo}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-[#f8f7f4]"
                  >
                    <ClipboardCopy className="h-4 w-4 text-slate-400" />
                    Copy Report (Markdown)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadMemo}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-[#f8f7f4]"
                  >
                    <Download className="h-4 w-4 text-slate-400" />
                    Download Report (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      window.print();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-[#f8f7f4]"
                  >
                    <Printer className="h-4 w-4 text-slate-400" />
                    Print / Save PDF
                  </button>

                  <div className="my-1 border-t border-[#f1efe9]" />

                  <button
                    type="button"
                    onClick={() => {
                      setShowMethod((v) => !v);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-[#f8f7f4]"
                  >
                    <BookOpen className="h-4 w-4 text-slate-400" />
                    {showMethod ? "Hide" : "How scoring works"}
                  </button>

                  {hasApiKey && (
                    <label className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-[#f8f7f4] cursor-pointer">
                      <span>Force live AI ({providerLabels[0].split(" ")[0]})</span>
                      <input
                        type="checkbox"
                        checked={preferLive}
                        onChange={(e) => setPreferLive(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Optional Scoring Guide Drawer */}
        {showMethod && (
          <div className="border-t border-[#eceae4] bg-[#fbfaf8] px-5 py-4 sm:px-7 animate-fade-up">
            <div className="mx-auto max-w-[1640px] flex items-start justify-between gap-6">
              <div className="grid grid-cols-1 gap-5 text-[13.5px] text-slate-600 md:grid-cols-3">
                <div>
                  <p className="font-semibold text-slate-900 mb-1">Type = Provenance</p>
                  <p className="leading-relaxed">
                    <strong className="text-rose-800">Direct</strong> follows from word meaning alone.{" "}
                    <strong className="text-amber-800">Inferential</strong> needs a world premise or faces a record-anchored explanation.{" "}
                    <strong>Filtered</strong> items are compatible under halos or scope.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900 mb-1">Deterministic Score (D × C × R × G)</p>
                  <p className="leading-relaxed">
                    Zero LLM numbers. Small doubt = <code className="font-mono text-xs">×{SMALL_DOUBT}</code>, real doubt ={" "}
                    <code className="font-mono text-xs">×{REAL_DOUBT}</code>. Bands: High ≥ {BANDS.high}, Medium {BANDS.medium}–{BANDS.high - 1}, Low &lt; {BANDS.medium}.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900 mb-1">Pragmatic Halos</p>
                  <p className="leading-relaxed">
                    Halo = ½ stated granularity (hour ±30m, half-hour ±15m, 5-min ±2.5m). Residual{" "}
                    <code className="font-mono text-xs">R = 1 − (h₁+h₂)/gap</code>; if R ≤ 0, filtered out as normal imprecision.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMethod(false)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Close scoring guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main 50/50 Full-Viewport Split Workspace */}
      <main className="mx-auto w-full max-w-[1640px] flex-1 min-h-0 px-5 py-5 sm:px-7">
        <div className="grid h-full grid-cols-1 gap-7 lg:grid-cols-2">
          {/* LEFT HALF (50%): Full-Height Source Depositions */}
          <section className="flex flex-col min-h-[540px] lg:min-h-0 lg:h-full gap-3">
            <div className="flex shrink-0 items-center justify-between gap-2 no-print">
              <div className="inline-flex items-center rounded-lg border border-[#e7e5df] bg-white p-0.5 text-xs font-medium">
                {(
                  [
                    ["both", "Both Depositions"],
                    ["earlier", result.earlier.shortLabel],
                    ["later", result.later.shortLabel],
                  ] as [TranscriptView, string][]
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setTranscriptView(v)}
                    className={`rounded-md px-3 py-1.5 transition-colors ${
                      transcriptView === v
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setTranscriptView(transcriptView === "edit" ? "both" : "edit")}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  transcriptView === "edit"
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-[#e7e5df] bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                {transcriptView === "edit" ? "Back to Reader" : "Edit / Upload"}
              </button>
            </div>

            {transcriptView === "edit" ? (
              <div className="flex flex-1 min-h-0 flex-col gap-3 animate-fade-up">
                {(
                  [
                    ["earlier", "Deposition I (Earlier)", earlierText, setEarlierText],
                    ["later", "Deposition II (Later)", laterText, setLaterText],
                  ] as const
                ).map(([side, title, val, setter]) => (
                  <div key={side} className="flex flex-1 min-h-0 flex-col rounded-xl border border-[#e7e5df] bg-white p-4">
                    <div className="flex shrink-0 items-center justify-between mb-2">
                      <span className="text-sm font-semibold text-slate-800">{title}</span>
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        Upload .txt
                        <input
                          type="file"
                          accept=".txt,.md"
                          className="hidden"
                          onChange={(e) => handleFileUpload(side, e.target.files?.[0] ?? null)}
                        />
                      </label>
                    </div>
                    <textarea
                      value={val}
                      onChange={(e) => {
                        setter(e.target.value);
                        setSelectedCase("custom");
                      }}
                      placeholder="Deposition of Witness — Date&#10;&#10;Q: ...&#10;A: ..."
                      className="clean-scroll flex-1 min-h-[160px] w-full resize-none rounded-lg border border-[#eceae4] bg-[#fbfaf8] p-3 font-mono text-[13px] leading-relaxed text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none transition-colors"
                    />
                  </div>
                ))}

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runAnalysis(earlierText, laterText, preferLive)}
                  className="flex shrink-0 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                  {loading ? "Analyzing depositions…" : "Analyze Depositions"}
                </button>
              </div>
            ) : (
              <div className="flex flex-1 min-h-0 flex-col gap-3">
                {(transcriptView === "both" || transcriptView === "earlier") && (
                  <TranscriptPane
                    transcript={result.earlier}
                    badgeLabel="Dep. I"
                    highlight={highlights.earlier}
                  />
                )}
                {(transcriptView === "both" || transcriptView === "later") && (
                  <TranscriptPane
                    transcript={result.later}
                    badgeLabel="Dep. II"
                    highlight={highlights.later}
                  />
                )}
              </div>
            )}
          </section>

          {/* RIGHT HALF (50%): Scrollable Contradiction Findings */}
          <section className="clean-scroll flex flex-col lg:h-full lg:overflow-y-auto lg:pr-1 space-y-5">
            {loading && progressMsg && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e7e5df] bg-white px-4 py-3 text-sm text-slate-700 shadow-xs animate-fade-up no-print">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="h-4 w-4 animate-spin text-slate-700 shrink-0" />
                  <span className="truncate">{progressMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={cancelAnalysis}
                  className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
            )}

            {isStale && !loading && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950 animate-fade-up no-print">
                <span>Transcripts have been edited — findings below reflect the previous version.</span>
                <button
                  type="button"
                  onClick={() => void runAnalysis(earlierText, laterText, preferLive)}
                  className="shrink-0 rounded-md bg-slate-900 px-3 py-1 font-semibold text-white hover:bg-slate-800"
                >
                  Re-analyze
                </button>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3.5 text-sm text-rose-900 animate-fade-up">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" />
                <p>{error}</p>
              </div>
            )}

            {/* Editorial Witness Header */}
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e7e5df] pb-4">
              <div>
                <h1 className="font-serif-legal text-3xl font-semibold tracking-tight text-slate-900 sm:text-[34px] leading-tight">
                  {witnessName}
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  {result.earlier.dateLabel} → {result.later.dateLabel}
                </p>
              </div>

              <div className="flex items-center gap-4 text-sm">
                <span className="inline-flex items-center gap-2 font-semibold text-rose-800">
                  <span className="h-2 w-2 rounded-full bg-rose-700" />
                  {result.counts.direct} Direct
                </span>
                <span className="inline-flex items-center gap-2 font-semibold text-amber-800">
                  <span className="h-2 w-2 rounded-full bg-amber-600" />
                  {result.counts.inferential} Inferential
                </span>
              </div>
            </div>

            {/* Clean Navigation & Filter Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="inline-flex items-center gap-1 rounded-lg bg-[#efede7]/80 p-1 text-[13px]">
                {(
                  [
                    ["ALL", `All (${result.issues.length})`],
                    ["DIRECT", `Direct (${result.counts.direct})`],
                    ["INFERENTIAL", `Inferential (${result.counts.inferential})`],
                  ] as const
                ).map(([f, label]) => {
                  const active = activeView === "brief" && typeFilter === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setActiveView("brief");
                        setTypeFilter(f);
                      }}
                      className={`rounded-md px-3.5 py-1.5 font-medium transition-all ${
                        active
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[13px]">
                {(
                  [
                    ["dismissed", `Filtered (${result.counts.dismissed})`],
                    ["timeline", "Timeline"],
                    ["coverage", "Coverage"],
                  ] as [ViewId, string][]
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setActiveView(v)}
                    className={`font-medium transition-colors ${
                      activeView === v
                        ? "text-slate-900 underline decoration-slate-900 underline-offset-4"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}

                {result.counts.review > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveView("review")}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      activeView === "review"
                        ? "bg-amber-600 text-white"
                        : "bg-amber-100 text-amber-900 hover:bg-amber-200"
                    }`}
                  >
                    Review ({result.counts.review})
                  </button>
                )}
              </div>
            </div>

            {/* Quiet Override Indicator */}
            {overrides.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[13px] text-slate-600 animate-fade-up no-print">
                <span className="truncate">
                  <strong className="text-slate-900">Attorney edit ({overrides.length}):</strong>{" "}
                  {overrides[overrides.length - 1]}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setResult(baselineResult);
                    setOverrides([]);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              </div>
            )}

            {/* Active View Body */}
            {activeView === "brief" && (
              <div className="space-y-4 pb-6">
                {filteredIssues.length === 0 ? (
                  <div className="rounded-xl border border-[#e7e5df] bg-white p-10 text-center text-sm text-slate-400">
                    No {typeFilter === "ALL" ? "" : typeFilter.toLowerCase() + " "}contradictions in this case.
                  </div>
                ) : (
                  filteredIssues.map((issue, idx) => (
                    <IssueCard
                      key={issue.id}
                      index={idx}
                      issue={issue}
                      claims={result.claims}
                      earlier={result.earlier}
                      later={result.later}
                      pinned={pinnedIds.includes(issue.id)}
                      onTogglePin={() =>
                        setPinnedIds((prev) =>
                          prev.includes(issue.id)
                            ? prev.filter((id) => id !== issue.id)
                            : [...prev, issue.id],
                        )
                      }
                      onDismissCard={() => setDismissedByCounsel((prev) => [...prev, issue.id])}
                      onHighlight={(eT, lT) => {
                        if (transcriptView === "edit") setTranscriptView("both");
                        setHighlights({ earlier: eT, later: lT });
                      }}
                      onOverride={handleLogicOverride}
                    />
                  ))
                )}
                {dismissedByCounsel.length > 0 && (
                  <div className="flex items-center justify-between rounded-lg border border-[#e7e5df] bg-white px-4 py-2.5 text-xs text-slate-500 no-print">
                    <span>{dismissedByCounsel.length} issue(s) hidden by counsel triage.</span>
                    <button
                      type="button"
                      onClick={() => setDismissedByCounsel([])}
                      className="font-semibold text-slate-700 hover:text-slate-900"
                    >
                      Restore all
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeView === "dismissed" && (
              <div className="pb-6">
                <DismissedPanel
                  result={result}
                  onHighlight={(eT, lT) => {
                    if (transcriptView === "edit") setTranscriptView("both");
                    setHighlights({ earlier: eT, later: lT });
                  }}
                />
              </div>
            )}

            {activeView === "timeline" && (
              <div className="pb-6">
                <TimelineView
                  result={result}
                  onHighlight={(t) => {
                    if (transcriptView === "edit") setTranscriptView("both");
                    setHighlights(
                      t.side === "earlier"
                        ? { earlier: t, later: null }
                        : { earlier: null, later: t },
                    );
                  }}
                />
              </div>
            )}

            {activeView === "coverage" && (
              <div className="pb-6">
                <CoveragePanel result={result} />
              </div>
            )}

            {activeView === "review" && (
              <div className="space-y-3.5 pb-6 animate-fade-up">
                {result.review.length === 0 ? (
                  <div className="rounded-xl border border-[#e7e5df] bg-white p-8 text-center">
                    <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-600 mb-2" />
                    <p className="text-base font-medium text-slate-900">Review queue is clear</p>
                  </div>
                ) : (
                  result.review.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-amber-200 bg-white p-5 text-sm space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-amber-800">
                          {r.kind.replace("_", " ")}
                        </span>
                        {r.kind === "VERIFY_DIRECTION" && r.relationPair && (
                          <button
                            type="button"
                            onClick={() => {
                              handleLogicOverride({
                                type: "flip_direction",
                                earlierId: r.relationPair!.earlierId,
                                laterId: r.relationPair!.laterId,
                                description: `Flipped ENTAILS arrow (${r.relationPair!.earlierId}↔${r.relationPair!.laterId})`,
                              });
                              setActiveView("brief");
                            }}
                            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            Flip Arrow &amp; Recompute
                          </button>
                        )}
                      </div>
                      <p className="text-slate-700 leading-relaxed">{r.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      <ApiKeyDialog
        open={apiModalOpen}
        value={sessionKey}
        serverHasKey={hasApiKey}
        serverProviders={providerLabels}
        onSave={setSessionKey}
        onClose={() => setApiModalOpen(false)}
      />
    </div>
  );
}
