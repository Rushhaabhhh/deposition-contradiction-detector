import { Workbench } from "@/components/Workbench";
import { SAMPLE_CASES } from "@/data/samples";
import { runEngine } from "@/lib/engine";
import { sha256Short } from "@/lib/llm/cache";
import { PROMPT_VERSION } from "@/lib/llm/prompts";
import { getConfiguredProviders } from "@/lib/llm/providers";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const webb = SAMPLE_CASES[0];
  const providers = getConfiguredProviders();

  const initialResult = runEngine(webb.earlier, webb.later, webb.outputs, {
    mode: "replay",
    replayNote: providers.length
      ? `Reference replay for “${webb.title}” (toggle Force live re-extraction to run with ${providers[0].label}).`
      : `Reference replay for “${webb.title}” — LLM outputs are recorded; every verdict and confidence score is computed live by the deterministic engine.`,
    providers: [webb.recordedWith],
    llmCalls: 0,
    durationMs: 1,
    promptVersion: PROMPT_VERSION,
    transcriptHashes: {
      earlier: sha256Short(webb.earlier),
      later: sha256Short(webb.later),
    },
    warnings: [],
  });

  const samples = SAMPLE_CASES.map((c) => ({
    id: c.id,
    title: c.title,
    subtitle: c.subtitle,
    earlier: c.earlier,
    later: c.later,
  }));

  return (
    <Workbench
      initialResult={initialResult}
      samples={samples}
      hasApiKey={providers.length > 0}
      providerLabels={providers.map((p) => p.label)}
    />
  );
}
