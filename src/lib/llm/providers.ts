import type { z } from "zod";
import { stripForbiddenScoreKeys } from "../schema";

export type ProviderId = "anthropic" | "openai" | "gemini" | "openrouter";

export interface ProviderConfig {
  id: ProviderId;
  model: string;
  apiKey: string;
  label: string;
}

export interface SessionKeyOverride {
  provider: ProviderId;
  apiKey: string;
  model?: string;
}

const DEFAULT_MODELS: Record<ProviderId, string> = {
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4.1",
  gemini: "gemini-2.5-flash",
  openrouter: "anthropic/claude-sonnet-4.5",
};

const DISPLAY_NAMES: Record<ProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Gemini",
  openrouter: "OpenRouter",
};

export function getConfiguredProviders(sessionOverride?: SessionKeyOverride | null): ProviderConfig[] {
  const list: ProviderConfig[] = [];

  if (sessionOverride?.apiKey?.trim()) {
    const id = sessionOverride.provider;
    const model = sessionOverride.model?.trim() || DEFAULT_MODELS[id];
    list.push({
      id,
      model,
      apiKey: sessionOverride.apiKey.trim(),
      label: `${DISPLAY_NAMES[id]} (${model})`,
    });
  }

  if (process.env.ANTHROPIC_API_KEY?.trim() && !list.some((p) => p.id === "anthropic")) {
    const model = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODELS.anthropic;
    list.push({ id: "anthropic", model, apiKey: process.env.ANTHROPIC_API_KEY.trim(), label: `Anthropic (${model})` });
  }
  if (process.env.OPENAI_API_KEY?.trim() && !list.some((p) => p.id === "openai")) {
    const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_MODELS.openai;
    list.push({ id: "openai", model, apiKey: process.env.OPENAI_API_KEY.trim(), label: `OpenAI (${model})` });
  }
  if (process.env.GEMINI_API_KEY?.trim() && !list.some((p) => p.id === "gemini")) {
    const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini;
    list.push({ id: "gemini", model, apiKey: process.env.GEMINI_API_KEY.trim(), label: `Gemini (${model})` });
  }
  if (process.env.OPENROUTER_API_KEY?.trim() && !list.some((p) => p.id === "openrouter")) {
    const model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODELS.openrouter;
    list.push({ id: "openrouter", model, apiKey: process.env.OPENROUTER_API_KEY.trim(), label: `OpenRouter (${model})` });
  }

  if (!sessionOverride?.apiKey?.trim()) {
    const forced = process.env.LLM_PROVIDER?.trim().toLowerCase() as ProviderId | undefined;
    if (forced) {
      const idx = list.findIndex((p) => p.id === forced);
      if (idx > 0) {
        const [picked] = list.splice(idx, 1);
        list.unshift(picked);
      }
    }
  }
  return list;
}

function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (match) return match[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) return trimmed.slice(firstBrace, lastBrace + 1);
  return trimmed;
}

const REQUEST_TIMEOUT_MS = 45_000;

async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Request cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchWithAbort(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Upstream LLM request timed out (45s).")), REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort(signal?.reason ?? new Error("Request cancelled by user."));
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw new DOMException("Request cancelled", "AbortError");
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
    if ((res.status === 429 || res.status === 529 || res.status === 503) && attempt < 2) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 20_000) : 4_000 * (attempt + 1);
      await sleepAbortable(delay, signal);
      continue;
    }
    return res;
  }
  throw new Error("Upstream LLM request failed after retries.");
}

async function rawComplete(
  p: ProviderConfig,
  system: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<string> {
  if (p.id === "anthropic") {
    const res = await fetchWithAbort(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": p.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: p.model,
          max_tokens: 4096,
          temperature: 0,
          system,
          messages: [{ role: "user", content: prompt }],
        }),
      },
      signal,
    );
    if (!res.ok) {
      const err = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic API error (${res.status}): ${err.slice(0, 260)}`);
    }
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((b) => b.type === "text")?.text;
    if (!text) throw new Error("Anthropic returned empty content.");
    return text;
  }

  if (p.id === "openai" || p.id === "openrouter") {
    const endpoint =
      p.id === "openrouter"
        ? "https://openrouter.ai/api/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";
    const res = await fetchWithAbort(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${p.apiKey}`,
        },
        body: JSON.stringify({
          model: p.model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
        }),
      },
      signal,
    );
    if (!res.ok) {
      const err = await res.text().catch(() => res.statusText);
      throw new Error(`${DISPLAY_NAMES[p.id]} API error (${res.status}): ${err.slice(0, 260)}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error(`${DISPLAY_NAMES[p.id]} returned empty content.`);
    return text;
  }

  // Gemini
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(p.model)}:generateContent?key=${encodeURIComponent(p.apiKey)}`;
  const res = await fetchWithAbort(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
    },
    signal,
  );
  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini API error (${res.status}): ${err.slice(0, 260)}`);
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned empty content.");
  return text;
}

/**
 * Calls the provider at temperature 0, strips any forbidden score/confidence keys
 * BEFORE Zod validation, propagates AbortSignal, and retries once on schema error.
 */
export async function callStructured<T>(
  provider: ProviderConfig,
  system: string,
  prompt: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    const userPrompt =
      attempt === 0
        ? prompt
        : `${prompt}\n\nYour previous JSON failed validation with:\n${lastError}\nReturn ONLY valid JSON matching the exact schema.`;
    const raw = await rawComplete(provider, system, userPrompt, signal);
    try {
      const parsed = JSON.parse(stripJsonFences(raw));
      const sanitized = stripForbiddenScoreKeys(parsed);
      const checked = schema.safeParse(sanitized);
      if (checked.success) return checked.data;
      lastError = checked.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`Structured LLM call failed after retry (${provider.label}): ${lastError}`);
}
