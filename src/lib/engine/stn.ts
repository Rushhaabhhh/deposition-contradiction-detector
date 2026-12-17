import type { Relation } from "../schema";
import { formatClock, formatDuration } from "./time";
import type { Claim, TemporalCycle } from "./types";

/**
 * Lightweight Simple Temporal Network (STN) checker (Dechter, Meiri & Pearl 1991).
 *
 * Models each time-anchored claim as a timepoint X_i with unary bounds
 *   (lo - haloLo) <= X_i <= (hi + haloHi)
 * encoded relative to reference zero Z:
 *   X_i - Z <= hi + haloHi   (edge Z -> X_i, weight +(hi + haloHi))
 *   Z - X_i <= -(lo - haloLo) (edge X_i -> Z, weight -(lo - haloLo))
 *
 * Plus binary ORDER constraints (from <= to => X_from - X_to <= 0, i.e., edge to -> from weight 0)
 * and SAME constraints (X_a == X_b => edges both ways weight 0), or optional min-duration edges
 * (X_to - X_from >= d => edge to -> from weight -d).
 *
 * Runs Bellman-Ford in O(V * E). A negative cycle proves that the set of time claims
 * is jointly unsatisfiable — catching 3+ statement temporal impossibilities that
 * pairwise comparison misses, with zero external solver dependencies.
 */

interface Edge {
  u: number;
  v: number;
  w: number;
}

export interface DurationConstraint {
  fromId: string;
  toId: string;
  minMinutes: number;
  label?: string;
}

export function checkTemporalNetwork(
  claims: Record<string, Claim>,
  relations: Relation[],
  durations: DurationConstraint[] = [],
): TemporalCycle[] {
  // Collect all time-valued claims
  const timeClaims = Object.values(claims).filter(
    (c) => !c.nonAssertion && c.answerType === "time" && c.value?.kind === "time",
  );
  if (timeClaims.length < 3 && durations.length === 0) return [];

  // Index 0 is reference origin Z = 0; 1..N are time claims
  const idToNode = new Map<string, number>();
  const nodeToClaim: (Claim | null)[] = [null];
  for (const c of timeClaims) {
    idToNode.set(c.id, nodeToClaim.length);
    nodeToClaim.push(c);
  }

  const edges: Edge[] = [];
  for (const c of timeClaims) {
    const idx = idToNode.get(c.id)!;
    const iv = c.value!;
    // X_i - Z <= hi + haloHi
    edges.push({ u: 0, v: idx, w: iv.hi + iv.haloHi });
    // Z - X_i <= -(lo - haloLo)
    edges.push({ u: idx, v: 0, w: -(iv.lo - iv.haloLo) });
  }

  let hasOrderOrDuration = durations.length > 0;

  for (const r of relations) {
    const a = idToNode.get(r.from);
    const b = idToNode.get(r.to);
    if (!a || !b) continue;
    if (r.kind === "ORDER") {
      // X_from <= X_to  <=>  X_from - X_to <= 0  <=>  edge b -> a with weight 0
      edges.push({ u: b, v: a, w: 0 });
      hasOrderOrDuration = true;
    } else if (r.kind === "SAME") {
      edges.push({ u: a, v: b, w: 0 });
      edges.push({ u: b, v: a, w: 0 });
    }
  }

  for (const d of durations) {
    const a = idToNode.get(d.fromId);
    const b = idToNode.get(d.toId);
    if (!a || !b) continue;
    // X_to - X_from >= minMinutes  <=>  X_from - X_to <= -minMinutes  <=>  edge b -> a weight -minMinutes
    edges.push({ u: b, v: a, w: -d.minMinutes });
  }

  if (!hasOrderOrDuration) return [];

  const n = nodeToClaim.length;
  const dist = new Array<number>(n).fill(0);
  const parent = new Array<number>(n).fill(-1);

  let updatedNode = -1;
  for (let iter = 0; iter < n; iter++) {
    updatedNode = -1;
    for (const e of edges) {
      if (dist[e.u] + e.w < dist[e.v] - 1e-9) {
        dist[e.v] = dist[e.u] + e.w;
        parent[e.v] = e.u;
        updatedNode = e.v;
      }
    }
    if (updatedNode === -1) break;
  }

  if (updatedNode === -1) return []; // Consistent temporal network!

  // Walk back n steps to enter the negative cycle
  let cur = updatedNode;
  for (let i = 0; i < n; i++) {
    if (parent[cur] === -1) break;
    cur = parent[cur];
  }

  const cycleNodes: number[] = [];
  const seen = new Set<number>();
  while (!seen.has(cur) && cur !== -1) {
    seen.add(cur);
    cycleNodes.push(cur);
    cur = parent[cur];
  }

  // Calculate total cycle deficit (negative weight magnitude)
  let cycleWeight = 0;
  for (let i = 0; i < cycleNodes.length; i++) {
    const v = cycleNodes[i];
    const u = parent[v];
    const edge = edges.find((e) => e.u === u && e.v === v);
    if (edge) cycleWeight += edge.w;
  }

  const involved = cycleNodes
    .filter((idx) => idx > 0)
    .map((idx) => nodeToClaim[idx]!)
    .filter(Boolean);

  if (involved.length < 2) return [];

  const deficit = Math.max(1, Math.round(Math.abs(cycleWeight)));
  const summary = involved
    .map((c) => `${c.id} (${formatClock(c.value!.lo)}: “${c.quote}”)`)
    .join(" → ");

  return [
    {
      id: `STN-${involved.map((c) => c.id).join("-")}`,
      claimIds: involved.map((c) => c.id),
      deficitMinutes: deficit,
      description: `Joint timeline impossibility across ${involved.length} time statements (${formatDuration(deficit)} deficit beyond pragmatic halos): ${summary}.`,
    },
  ];
}
