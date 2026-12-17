import type { z } from "zod";

export type ProviderId = "anthropic" | "openai" | "gemini";

export interface ProviderConfig {
  id: ProviderId;
  model: string;
  apiKey: string;
  label: string;
}

export function getConfiguredProviders(): ProviderConfig[] {
  const list: ProviderConfig[] = [];
  if (process.env.ANTHROPIC_API_KEY?.trim()) {
    const model = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-4-5";
    list.push({ id: "anthropic", model, apiKey: process.env.ANTHROPIC_API_KEY.trim(), label: `Anthropic (${model})` });
  }
  if (process.env.OPENAI_API_KEY?.trim()) {
    const model = process.env.OPENAI_MODEL?.trim() || "gpt-4.1";
    list.push({ id: "openai", model, apiKey: process.env.OPENAI_API_KEY.trim(), label: `OpenAI (${model})` });
  }
  if (process.env.GEMINI_API_KEY?.trim()) {
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    list.push({ id: "gemini", model, apiKey: process.env.GEMINI_API_KEY.trim(), label: `Gemini (${model})` });
  }

  const forced = process.env.LLM_PROVIDER?.trim().toLowerCase() as ProviderId | undefined;
  if (forced) {
    const idx = list.findIndex((p) => p.id === forced);
    if (idx > 0) {
      const [picked] = list.splice(idx, 1);
      list.unshift(picked);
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

async function rawComplete(p: ProviderConfig, system: string, prompt: string): Promise<string> {
  if (p.id === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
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
    });
    if (!res.ok) {
      const err = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic API error (${res.status}): ${err.slice(0, 300)}`);
    }
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((b) => b.type === "text")?.text;
    if (!text) throw new Error("Anthropic returned empty content.");
    return text;
  }

  if (p.id === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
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
    });
    if (!res.ok) {
      const err = await res.text().catch(() => res.statusText);
      throw new Error(`OpenAI API error (${res.status}): ${err.slice(0, 300)}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("OpenAI returned empty content.");
    return text;
  }

  // Gemini
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(p.model)}:generateContent?key=${encodeURIComponent(p.apiKey)}`;
  const res = await fetch(url, {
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
  });
  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini API error (${res.status}): ${err.slice(0, 300)}`);
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned empty content.");
  return text;
}

/**
 * Calls the provider at temperature 0, parses JSON, validates with Zod,
 * and retries once with the validation error if needed.
 */
export async function callStructured<T>(
  provider: ProviderConfig,
  system: string,
  prompt: string,
  schema: z.ZodType<T>,
): Promise<T> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const userPrompt =
      attempt === 0
        ? prompt
        : `${prompt}\n\nYour previous JSON failed validation with:\n${lastError}\nReturn ONLY valid JSON matching the exact schema.`;
    const raw = await rawComplete(provider, system, userPrompt);
    try {
      const parsed = JSON.parse(stripJsonFences(raw));
      const checked = schema.safeParse(parsed);
      if (checked.success) return checked.data;
      lastError = checked.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`Structured LLM call failed after retry (${provider.label}): ${lastError}`);
}
