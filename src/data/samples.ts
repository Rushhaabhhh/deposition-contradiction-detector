import type { LlmOutputs } from "@/lib/schema";
import rawSamples from "./samples.json";

export interface SampleCase {
  id: string;
  title: string;
  subtitle: string;
  earlier: string;
  later: string;
  recordedWith: string;
  outputs: LlmOutputs;
}

export const SAMPLE_CASES: SampleCase[] = rawSamples as SampleCase[];

function norm(s: string): string {
  return s.replace(/\r\n?/g, "\n").replace(/[\u2013\u2014]/g, "-").trim();
}

export function findSampleCase(a: string, b: string): SampleCase | null {
  const na = norm(a);
  const nb = norm(b);
  for (const c of SAMPLE_CASES) {
    const ce = norm(c.earlier);
    const cl = norm(c.later);
    if ((na === ce && nb === cl) || (na === cl && nb === ce)) return c;
  }
  return null;
}
