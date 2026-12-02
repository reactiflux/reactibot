type Span = [start: number, end?: number];
export type StageSession = {
  topic: string;
  start: number;
  listeners: Map<string, { name: string; spans: Span[] }>;
};

export const stageJoin = (
  s: StageSession,
  id: string,
  name: string,
  now = Date.now(),
) => {
  const l = s.listeners.get(id) ?? { name, spans: [] };
  l.spans.push([now]);
  s.listeners.set(id, l);
};

export const stageLeave = (s: StageSession, id: string, now = Date.now()) => {
  const last = s.listeners.get(id)?.spans.at(-1);
  if (last && last[1] === undefined) last[1] = now;
};

const WIDTH = 40;
const HEIGHT = 6;
const MAX_ROWS = 20;
const BLOCKS = " ▁▂▃▄▅▆▇█";
const DURATION_BUCKETS = [5, 15, 30, 60, Infinity];
const min = (ms: number) => Math.round(ms / 60_000);
const unix = (ms: number) => Math.floor(ms / 1000);
const spark = (xs: number[]) => {
  const max = Math.max(...xs, 1);
  return xs.map((x) => BLOCKS[Math.ceil((x / max) * 8)]).join("");
};

/** Returns two Discord messages: an overview, then the top listeners. */
export const stageReport = (s: StageSession, end: number): string[] => {
  const total = Math.max(end - s.start, 1);
  const header = `**Stage ended: ${s.topic}** <t:${unix(s.start)}:t>–<t:${unix(end)}:t> (${min(total)} min)`;

  const people = [...s.listeners.values()]
    .map(({ name, spans }) => {
      const closed = spans.map(([a, b]) => [a, b ?? end] as const);
      return {
        name: name.replace(/`/g, "").slice(0, 12).padEnd(12),
        spans: closed,
        ms: closed.reduce((t, [a, b]) => t + b - a, 0),
        stayed: spans.at(-1)?.[1] === undefined,
      };
    })
    .sort((a, b) => b.ms - a.ms);
  if (people.length === 0) return [`${header}\nNo listeners.`];

  // Sweep join/leave events (leaves first on ties) for peak and per-column max.
  const events = people
    .flatMap((p) =>
      p.spans.flatMap(([a, b]) => [[a, 1] as const, [b, -1] as const]),
    )
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const cols = [...Array(WIDTH).keys()];
  const colEnd = (i: number) => s.start + (total * (i + 1)) / WIDTH;
  const col = (t: number) =>
    Math.min(WIDTH - 1, Math.floor(((t - s.start) / total) * WIDTH));
  let cur = 0;
  let peak = 0;
  let peakAt = s.start;
  let e = 0;
  const concurrent = cols.map((i) => {
    let m = cur;
    for (; e < events.length && events[e][0] < colEnd(i); e++) {
      cur += events[e][1];
      m = Math.max(m, cur);
      if (cur > peak) [peak, peakAt] = [cur, events[e][0]];
    }
    return m;
  });
  const joins = cols.map(() => 0);
  const leaves = cols.map(() => 0);
  for (const [t, d] of events) {
    if (d > 0) joins[col(t)]++;
    else if (t < end) leaves[col(t)]++;
  }

  const durations = people.map((p) => p.ms).sort((a, b) => a - b);
  const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
  const median = durations[Math.floor(durations.length / 2)];

  // Area chart, HEIGHT rows of eighth-blocks, top row first.
  const label = (n: number | string) => String(n).padStart(4);
  const area = [...Array(HEIGHT).keys()].reverse().map((r) => {
    const bar = concurrent
      .map((c) => {
        const fill = Math.round((c / peak) * HEIGHT * 8) - r * 8;
        return BLOCKS[Math.max(0, Math.min(8, fill))];
      })
      .join("");
    return `${label(r === HEIGHT - 1 ? peak : r === 0 ? 0 : "")} ┤${bar}`;
  });
  const axis = (pad: number) =>
    " ".repeat(pad) + `0m`.padEnd(WIDTH - 1) + `${min(total)}m`;

  let lo = 0;
  const histogram = DURATION_BUCKETS.map((hi) => {
    const n = durations.filter(
      (d) => d >= lo * 60_000 && d < hi * 60_000,
    ).length;
    const name = hi === Infinity ? `${lo}m+` : `${lo}–${hi}m`;
    lo = hi;
    return [name, n] as const;
  });
  const histMax = Math.max(...histogram.map(([, n]) => n));
  const histRows = histogram.map(
    ([name, n]) =>
      `${name.padEnd(7)} ${"█".repeat(Math.ceil((n / histMax) * 30))} ${n}`,
  );

  const overview = [
    header,
    `${people.length} listeners · peak ${peak} at +${min(peakAt - s.start)}m · avg ${min(avg)}m · median ${min(median)}m · ${people.filter((p) => p.stayed).length} stayed to the end`,
    "```",
    "Listening",
    ...area,
    axis(6),
    "",
    `joins  ${spark(joins)} ${Math.max(...joins)} max`,
    `leaves ${spark(leaves)} ${Math.max(...leaves)} max`,
    "",
    "Time listened",
    ...histRows,
    "```",
  ].join("\n");

  const present = (spans: (readonly [number, number])[], i: number) => {
    const a = s.start + (total * i) / WIDTH;
    return spans.some(([x, y]) => x < colEnd(i) && y > a);
  };
  const rows = people
    .slice(0, MAX_ROWS)
    .map(
      (p) =>
        `${p.name} ${cols.map((i) => (present(p.spans, i) ? "█" : "·")).join("")} ${min(p.ms)}m`,
    );
  const top = [
    `**Top ${rows.length} listeners** (of ${people.length})`,
    "```",
    ...rows,
    axis(13),
    "```",
  ].join("\n");

  return [overview, top];
};
