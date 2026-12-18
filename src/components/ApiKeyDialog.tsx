"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import type { ProviderId, SessionKeyOverride } from "@/lib/llm/providers";

interface ApiKeyDialogProps {
  open: boolean;
  value: SessionKeyOverride | null;
  serverHasKey: boolean;
  serverProviders: string[];
  onSave: (val: SessionKeyOverride | null) => void;
  onClose: () => void;
}

const PROVIDERS: { id: ProviderId; name: string; placeholder: string; defaultModel: string }[] = [
  { id: "anthropic", name: "Anthropic (Claude)", placeholder: "sk-ant-...", defaultModel: "claude-sonnet-4-5" },
  { id: "gemini", name: "Google Gemini", placeholder: "AIza...", defaultModel: "gemini-2.5-flash" },
  { id: "openai", name: "OpenAI", placeholder: "sk-...", defaultModel: "gpt-4.1" },
  { id: "openrouter", name: "OpenRouter", placeholder: "sk-or-...", defaultModel: "anthropic/claude-sonnet-4.5" },
];

export function ApiKeyDialog({
  open,
  value,
  serverHasKey,
  serverProviders,
  onSave,
  onClose,
}: ApiKeyDialogProps) {
  const [provider, setProvider] = useState<ProviderId>(value?.provider ?? "anthropic");
  const [apiKey, setApiKey] = useState<string>(value?.apiKey ?? "");
  const [model, setModel] = useState<string>(value?.model ?? "");

  if (!open) return null;

  const activeMeta = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) {
      onSave(null);
    } else {
      onSave({
        provider,
        apiKey: apiKey.trim(),
        model: model.trim() || undefined,
      });
    }
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4 animate-fade-up"
      role="dialog"
      aria-modal="true"
      aria-label="API Settings"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#e7e5df] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-800">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-serif-legal text-lg font-semibold text-slate-900">API Settings</h2>
              <p className="text-xs text-slate-500">Session-only key for live custom transcripts</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {serverHasKey && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
            <span>
              Server environment already configured: <strong>{serverProviders.join(", ")}</strong>. Enter a key below only if you want to override it for this tab.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderId)}
              className="w-full rounded-lg border border-[#e7e5df] bg-[#fbfaf8] px-3 py-2 text-sm text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none"
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">API Key</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={activeMeta.placeholder}
              autoComplete="off"
              className="w-full rounded-lg border border-[#e7e5df] bg-[#fbfaf8] px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-400 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Model <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={activeMeta.defaultModel}
              className="w-full rounded-lg border border-[#e7e5df] bg-[#fbfaf8] px-3 py-2 font-mono text-xs text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none"
            />
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Held in browser memory for this tab only — never written to disk or localStorage, and discarded when you close the tab.
          </p>

          <div className="flex items-center justify-between gap-2 pt-2">
            {value ? (
              <button
                type="button"
                onClick={() => {
                  setApiKey("");
                  onSave(null);
                  onClose();
                }}
                className="text-xs font-medium text-rose-700 hover:underline"
              >
                Clear session key
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#e7e5df] px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Use for Session
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
