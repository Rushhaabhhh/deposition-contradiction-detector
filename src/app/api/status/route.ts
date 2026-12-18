import { NextResponse } from "next/server";
import { SAMPLE_CASES } from "@/data/samples";
import { getConfiguredProviders } from "@/lib/llm/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const providers = getConfiguredProviders().map((p) => ({
    id: p.id,
    model: p.model,
    label: p.label,
  }));

  const samples = SAMPLE_CASES.map((c) => ({
    id: c.id,
    title: c.title,
    subtitle: c.subtitle,
    earlier: c.earlier,
    later: c.later,
  }));

  return NextResponse.json({
    hasApiKey: providers.length > 0,
    providers,
    samples,
  });
}
