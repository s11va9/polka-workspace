type Endpoint = { id: string } | null;
type Connection = { from: Endpoint; to: Endpoint };
const tones = ["blue", "teal", "violet", "ochre"] as const;
type Chain = { index: number; tone: (typeof tones)[number] };

// A branch or a join belongs to the same visible chain. Direction only affects
// the arrows. Never infer a connection through an inaccessible task.
export function dependencyChains(edges: readonly Connection[]) {
  const links = new Map<string, Set<string>>();
  function connect(a: string, b: string) {
    if (!links.has(a)) links.set(a, new Set());
    links.get(a)!.add(b);
  }
  for (const { from, to } of edges) {
    if (!from || !to || from.id === to.id) continue;
    connect(from.id, to.id);
    connect(to.id, from.id);
  }
  const chains = new Map<string, Chain>();
  let count = 0;
  // Stable across sorting, grouping and the order in which the edges arrived.
  for (const id of [...links.keys()].sort()) {
    if (chains.has(id)) continue;
    const chain = { index: count + 1, tone: tones[count % tones.length]! };
    count++;
    const pending = [id];
    chains.set(id, chain);
    while (pending.length) {
      for (const next of links.get(pending.pop()!)!) {
        if (chains.has(next)) continue;
        chains.set(next, chain);
        pending.push(next);
      }
    }
  }
  return chains;
}

// Trace only the immediate neighbours, even if the whole plan is a single chain.
export function adjacentTasks(edges: readonly Connection[], selected: string | undefined) {
  const neighbours = new Set<string>();
  if (selected) {
    for (const { from, to } of edges) {
      if (!from || !to || from.id === to.id) continue;
      if (from.id === selected) neighbours.add(to.id);
      if (to.id === selected) neighbours.add(from.id);
    }
  }
  return neighbours;
}

type Bar = { left: number; size: number; index: number };
export function connectionPath(a: Bar, b: Bar, rowHeight: number, trackWidth: number) {
  const x = a.left + a.size,
    y = (a.index + 0.5) * rowHeight,
    tx = b.left,
    ty = (b.index + 0.5) * rowHeight;
  if (tx - x >= 18) {
    const bend = tx - Math.min(12, (tx - x) / 2);
    return `M${x} ${y} H${bend} V${ty} H${tx}`;
  }
  // Adjacent and overlapping dates need a turn *between* rows. Never cross
  // the target bar to reach its left edge or draw outside the visible range.
  const sign = Math.sign(ty - y);
  const lane = ty - (sign * rowHeight) / 2;
  const start = x + 10 < trackWidth ? `M${x} ${y} h10` : `M${x - Math.min(a.size / 2, 8)} ${y + sign * 14}`;
  const end = tx >= 10 ? `H${tx - 10} V${ty} H${tx}` : `H${tx + Math.min(b.size / 2, 8)} V${ty - sign * 14}`;
  return `${start} V${lane} ${end}`;
}
