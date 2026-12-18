import { NextResponse } from "next/server";
import { z } from "zod";
import { analyzeTranscripts, NeedsApiKeyError } from "@/lib/llm/pipeline";
import type { ProviderId, SessionKeyOverride } from "@/lib/llm/providers";

const MAX_CHARS = 250_000;

const BodySchema = z.object({
  earlier: z
    .string()
    .min(10, "Earlier transcript is required.")
    .max(MAX_CHARS, "Earlier transcript exceeds 250k character limit."),
  later: z
    .string()
    .min(10, "Later transcript is required.")
    .max(MAX_CHARS, "Later transcript exceeds 250k character limit."),
  preferLive: z.boolean().optional(),
  thorough: z.boolean().optional(),
});

function readSessionKey(req: Request): SessionKeyOverride | null {
  const apiKey = req.headers.get("x-session-api-key")?.trim();
  const provider = req.headers.get("x-session-provider")?.trim().toLowerCase() as ProviderId | undefined;
  const model = req.headers.get("x-session-model")?.trim() || undefined;
  if (!apiKey || !provider || !["anthropic", "openai", "gemini", "openrouter"].includes(provider)) {
    return null;
  }
  return { provider, apiKey, model };
}

export async function POST(req: Request) {
  let body: z.infer<typeof BodySchema>;
  try {
    const json = await req.json();
    const parsed = BodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body." },
        { status: 400 },
      );
    }
    body = parsed.data;
  } catch {
    return NextResponse.json({ error: "Malformed JSON request body." }, { status: 400 });
  }

  const sessionKey = readSessionKey(req);
  const wantsStream = req.headers.get("accept")?.includes("text/event-stream");

  if (!wantsStream) {
    try {
      const result = await analyzeTranscripts(body.earlier, body.later, {
        preferLive: body.preferLive ?? false,
        thorough: body.thorough ?? false,
        sessionKey,
        signal: req.signal,
      });
      return NextResponse.json(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return NextResponse.json({ error: "Analysis cancelled." }, { status: 499 });
      }
      if (err instanceof NeedsApiKeyError) {
        return NextResponse.json({ code: "NEEDS_API_KEY", error: err.message }, { status: 503 });
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Analysis failed." },
        { status: 500 },
      );
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // Stream already closed
        }
      };
      try {
        const result = await analyzeTranscripts(body.earlier, body.later, {
          preferLive: body.preferLive ?? false,
          thorough: body.thorough ?? false,
          sessionKey,
          signal: req.signal,
          onProgress: (stage, detail) => send("progress", { stage, detail }),
        });
        send("result", result);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          send("cancelled", { message: "Analysis cancelled." });
        } else if (err instanceof NeedsApiKeyError) {
          send("error", { code: "NEEDS_API_KEY", error: err.message });
        } else {
          send("error", { error: err instanceof Error ? err.message : "Analysis failed." });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
