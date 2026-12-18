import { REAL_DOUBT, SMALL_DOUBT } from "./engine";
import type { AnalysisResult } from "./engine/types";

export function buildImpeachmentMemo(
  res: AnalysisResult,
  overrides: string[] = [],
  pinnedIds: string[] = [],
): string {
  const witness = res.earlier.witness ?? res.later.witness ?? "Witness";
  const lines: string[] = [];

  lines.push(`# Deposition Impeachment Memorandum — ${witness}`);
  lines.push("");
  lines.push(`- **Earlier Deposition:** ${res.earlier.title} (${res.earlier.dateLabel})`);
  lines.push(`- **Later Deposition:** ${res.later.title} (${res.later.dateLabel})`);
  lines.push(
    `- **Summary:** ${res.counts.direct} Direct · ${res.counts.inferential} Inferential · ${res.counts.dismissed} Dismissed (false positives) · ${res.counts.review} Review`,
  );
  lines.push(`- **Mode:** ${res.meta.mode === "replay" ? "Reference replay (deterministic engine)" : `Live (${res.meta.providers.join(", ")})`}`);
  lines.push("");

  lines.push("## Actionable Contradictions");
  lines.push("");

  if (!res.issues.length) {
    lines.push("No actionable contradictions identified.");
    lines.push("");
  }

  const ordered = [...res.issues].sort((a, b) => {
    const ap = pinnedIds.includes(a.id) ? 1 : 0;
    const bp = pinnedIds.includes(b.id) ? 1 : 0;
    return bp - ap;
  });

  ordered.forEach((issue, idx) => {
    const pinTag = pinnedIds.includes(issue.id) ? " ★ PINNED" : "";
    lines.push(`### ${idx + 1}. ${issue.label} — ${issue.type} (Confidence: ${issue.score}/100 · ${issue.band})${pinTag}`);
    lines.push("");

    for (const f of issue.findings) {
      const cE = res.claims[f.earlier];
      const cL = res.claims[f.later];
      lines.push(`- **${res.earlier.shortLabel} (Q${cE?.turn}):** "${cE?.quote}"`);
      lines.push(`- **${res.later.shortLabel} (Q${cL?.turn}):** "${cL?.quote}"`);
      lines.push(`- **Why ${f.type}:** ${f.explanation}`);
      if (f.premise) lines.push(`- **Required premise / bridge:** ${f.premise}`);
      if (f.reconciliation) {
        lines.push(
          `- **Likely witness explanation (anchored in record):** ${f.reconciliation.gloss} (Anchor: "${f.reconciliation.anchor}")`,
        );
      }
      if (f.crossExamQuestion) {
        lines.push(`- **Suggested cross-examination question:** *${f.crossExamQuestion}*`);
      }
      if (f.score) {
        const math = f.score.ledger.map((l) => `${l.factor}:${l.label} (×${l.multiplier})`).join(" · ");
        lines.push(`- **Score breakdown (${f.score.value}/100):** ${math}`);
      }
      if (f.flipPoint) lines.push(`- **Flip point:** ${f.flipPoint}`);
      lines.push("");
    }

    for (const ann of issue.annotations) {
      lines.push(`> **${ann.kind.replace("_", " ")}:** ${ann.text}`);
      lines.push("");
    }
  });

  if (res.coverage.drift.length || res.coverage.notRevisited.length) {
    lines.push("## Examination Coverage & Follow-Up");
    lines.push("");
    for (const d of res.coverage.drift) {
      lines.push(`- **Question Drift:** ${d.text}`);
      lines.push(`  - *Suggested re-ask:* ${d.followUp}`);
    }
    for (const n of res.coverage.notRevisited) {
      lines.push(`- **Not revisited in ${res.later.shortLabel}:** ${n.label}`);
    }
    lines.push("");
  }

  if (res.dismissed.length) {
    lines.push("## Dismissed False Positives (Audit Trail)");
    lines.push("");
    for (const d of res.dismissed) {
      const cE = res.claims[d.earlier];
      const cL = res.claims[d.later];
      lines.push(
        `- **[${d.reason}]** ${res.earlier.shortLabel} Q${cE?.turn} ("${cE?.quote}") vs ${res.later.shortLabel} Q${cL?.turn} ("${cL?.quote}") — ${d.explanation}`,
      );
    }
    lines.push("");
  }

  if (overrides.length) {
    lines.push("## Attorney Logic Overrides (Audit Trail)");
    lines.push("");
    for (const o of overrides) lines.push(`- ${o}`);
    lines.push("");
  }

  lines.push("## Cryptographic Provenance & Engine Parameters");
  lines.push("");
  lines.push(`- **Engine:** v${res.meta.engineVersion} · **Prompt:** ${res.meta.promptVersion ?? "n/a"}`);
  lines.push(`- **Doubt Constants:** small = ×${SMALL_DOUBT}, real = ×${REAL_DOUBT} · **Halo:** ½ granularity`);
  if (res.meta.transcriptHashes) {
    lines.push(
      `- **Transcript SHA-256 (prefix):** Earlier \`${res.meta.transcriptHashes.earlier}\` · Later \`${res.meta.transcriptHashes.later}\``,
    );
  }
  lines.push("");
  lines.push("---");
  lines.push("*Decision support only — not legal advice. Verify all citations against the certified court reporter transcript.*");
  return lines.join("\n");
}
