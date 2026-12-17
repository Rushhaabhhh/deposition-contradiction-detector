import type { LlmOutputs } from "../schema";
import { TORRES_APRIL, TORRES_OCTOBER, TORRES_OUTPUTS } from "./torres";
import { WEBB_MARCH, WEBB_OUTPUTS, WEBB_SEPTEMBER } from "./webb";

export interface SampleCase {
  id: string;
  title: string;
  subtitle: string;
  earlier: string;
  later: string;
  recordedWith: string;
  outputs: LlmOutputs;
}

export const SAMPLE_CASES: SampleCase[] = [
  {
    id: "webb",
    title: "Marcus Webb — Warehouse Alibi",
    subtitle: "March 2023 vs. September 2023 · Assignment benchmark (4 issues, 4 dismissed)",
    earlier: WEBB_MARCH,
    later: WEBB_SEPTEMBER,
    recordedWith: "Reference replay (verified QUD extraction)",
    outputs: WEBB_OUTPUTS,
  },
  {
    id: "torres",
    title: "Elena Torres — Oak Ave Collision",
    subtitle: "April 2024 vs. October 2024 · Demonstrates 'around 8' vs '8:05' & speed tolerance",
    earlier: TORRES_APRIL,
    later: TORRES_OCTOBER,
    recordedWith: "Reference replay (verified QUD extraction)",
    outputs: TORRES_OUTPUTS,
  },
];

function norm(s: string): string {
  return s.replace(/\r\n?/g, "\n").trim();
}

export function findReplayFixture(a: string, b: string): SampleCase | null {
  const na = norm(a);
  const nb = norm(b);
  for (const c of SAMPLE_CASES) {
    const ce = norm(c.earlier);
    const cl = norm(c.later);
    if ((na === ce && nb === cl) || (na === cl && nb === ce)) return c;
  }
  return null;
}
