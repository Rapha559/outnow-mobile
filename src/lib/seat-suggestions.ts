import { available, priceMinor, type Filters, type Seat, type SeatingData } from "./buyer-seats";
import { seatRows } from "./seat-rows";

export type Preference = "best" | "price" | "centre";
export type Suggestion = { seats: Seat[]; gaps: number };
export type SeatGuide = ReturnType<typeof seatGuide>;
type Window = {
  run: Seat[];
  start: number;
  gaps: number;
  unit: number;
  centrality: number;
  distance: number;
};

function eligible(s: Seat, size: number) {
  return (
    s.kind === "STANDARD" &&
    available(s) &&
    !!s.seatNumber?.trim() &&
    Number.isSafeInteger(s.maxPerOrder) &&
    s.maxPerOrder! >= size &&
    (priceMinor(s.price) ?? 0) > 0
  );
}

function matchesRate(a: Seat, b: Seat) {
  return a.price === b.price && a.ticketTypeId === b.ticketTypeId && a.ticketTypeName === b.ticketTypeName;
}

// Check every position, including the interior of the window. Never span
// ticket classes or use a remaining allocation below the full group size.
function fits(run: Seat[], start: number, size: number) {
  if (start < 0 || start + size > run.length || !Number.isInteger(size) || size < 1 || size > 20)
    return false;
  const first = run[start];
  for (let i = start; i < start + size; i++)
    if (!matchesRate(run[i], first) || !eligible(run[i], size)) return false;
  return true;
}

function gapCount(length: number, start: number, size: number) {
  return Number(start === 1) + Number(length - start - size === 1);
}

const collate = typeof Intl.Collator === "function"
  ? new Intl.Collator("en-GB", { numeric: true }).compare
  : (a: string, b: string) => a.localeCompare(b);
function compare(a: Window, b: Window, preference: Preference) {
  const x = a.run[a.start],
    y = b.run[b.start];
  // A deliberate lowest-price search must never be silently upsold to avoid a gap.
  return (
    (preference === "price" ? a.unit - b.unit : 0) ||
    a.gaps - b.gaps ||
    (preference === "centre" ? a.centrality - b.centrality : 0) ||
    a.distance + 0.3 * a.centrality - (b.distance + 0.3 * b.centrality) ||
    a.unit - b.unit ||
    collate(x.sectionName, y.sectionName) ||
    collate(x.rowLabel || "", y.rowLabel || "") ||
    collate(x.seatNumber || "", y.seatNumber || "") ||
    collate(x.id, y.id)
  );
}

function index(data: SeatingData) {
  const runs = seatRows(data);
  const positions = new Map<string, { run: Seat[]; at: number }>();
  for (const run of runs) run.forEach((s, at) => positions.set(s.id, { run, at }));
  // Keep the row centre fixed when other people take seats.
  const ranges = new Map<string, { first: number; last: number }>();
  for (const s of data.seats) {
    if (!s.rowLabel || !s.seatNumber?.trim()) continue;
    const number = Number(s.seatNumber);
    if (!Number.isSafeInteger(number)) continue;
    const key = JSON.stringify([s.sectionName, s.rowLabel]);
    const range = ranges.get(key);
    if (!range) ranges.set(key, { first: number, last: number });
    else {
      range.first = Math.min(range.first, number);
      range.last = Math.max(range.last, number);
    }
  }
  return { runs, positions, ranges };
}

// Geometry is indexed at most once per snapshot and only when a buyer
// requests help or selects a standard seat. Nothing here holds inventory.
export function seatGuide(data: SeatingData) {
  let cached: ReturnType<typeof index> | undefined;
  const rows = () => (cached ??= index(data));
  const { canvasWidth, canvasHeight, objects } = data.event;
  const diagonal = Math.max(1, Math.hypot(canvasWidth, canvasHeight));
  const targets = (objects || [])
    .filter((o) => o.kind === "stage")
    .map((o) => ({ x: o.x + o.width / 2, y: o.y + o.height / 2 }));
  const hasStage = targets.length > 0;
  if (!hasStage) targets.push({ x: canvasWidth / 2, y: canvasHeight / 2 });

  function suggest(size: number, preference: Preference, filters: Filters): Suggestion[] {
    if (!Number.isInteger(size) || size < 1 || size > 20 || (filters.kind && filters.kind !== "STANDARD"))
      return [];
    const { runs, ranges } = rows();
    const best: Window[] = [];
    for (const run of runs) {
      if (run.length < size) continue;
      const first = run[0];
      if (
        (filters.section && filters.section !== first.sectionName) ||
        (filters.row && filters.row !== first.rowLabel)
      )
        continue;
      const range = ranges.get(JSON.stringify([first.sectionName, first.rowLabel]));
      for (let start = 0; start <= run.length - size; start++) {
        if (!fits(run, start, size)) continue;
        const a = run[start],
          b = run[start + size - 1];
        const middle = (Number(a.seatNumber) + Number(b.seatNumber)) / 2;
        const centrality =
          range && range.last > range.first && Number.isFinite(middle)
            ? Math.abs(2 * middle - range.last - range.first) / (range.last - range.first)
            : 1;
        const x = (a.x + b.x) / 2,
          y = (a.y + b.y) / 2;
        let d = Infinity;
        for (const target of targets) d = Math.min(d, (x - target.x) ** 2 + (y - target.y) ** 2);
        const option = {
          run,
          start,
          unit: a.price,
          centrality,
          distance: Math.sqrt(d) / diagonal,
          gaps: gapCount(run.length, start, size),
        };
        // Keep just three ranked windows, rather than allocating every possible group.
        let at = 0;
        while (at < best.length && compare(best[at], option, preference) <= 0) at++;
        if (at < 3) {
          best.splice(at, 0, option);
          if (best.length > 3) best.pop();
        }
      }
    }
    return best.map(({ run, start, gaps }) => ({ seats: run.slice(start, start + size), gaps }));
  }

  // A poll can invalidate a window even if its IDs survive (new aisle,
  // change in the adjacent seats, price, quantity limit or geometry).
  function resolve(option: Suggestion) {
    const position = rows().positions.get(option.seats[0]?.id);
    if (!position) return null;
    const { run, at } = position,
      size = option.seats.length;
    if (!fits(run, at, size) || gapCount(run.length, at, size) !== option.gaps) return null;
    for (let i = 0; i < size; i++) {
      const a = option.seats[i],
        b = run[at + i];
      if (
        a.id !== b.id ||
        a.sectionName !== b.sectionName ||
        a.rowLabel !== b.rowLabel ||
        a.seatNumber !== b.seatNumber ||
        a.x !== b.x ||
        a.y !== b.y ||
        !matchesRate(a, b) ||
        a.maxPerOrder !== b.maxPerOrder
      )
        return null;
    }
    return run.slice(at, at + size);
  }

  function advice(selected: Seat[]) {
    if (!selected.length || selected.some((s) => s.kind !== "STANDARD")) return null;
    const { positions } = rows();
    const picked = new Set(selected.map((s) => s.id));
    const singles = new Set<Seat>();
    const affected = new Set<Seat[]>();
    let min = Infinity,
      max = -Infinity;
    for (const seat of selected) {
      const position = positions.get(seat.id);
      if (!position) return null;
      const { run, at } = position;
      affected.add(run);
      min = Math.min(min, at);
      max = Math.max(max, at);
      for (const step of [-1, 1]) {
        const adjacent = run[at + step],
          beyond = run[at + 2 * step];
        if (adjacent && !picked.has(adjacent.id) && (!beyond || picked.has(beyond.id))) singles.add(adjacent);
      }
    }
    if (!singles.size) return null;
    const size = selected.length;
    let alternative: Suggestion | null = null;
    if (affected.size === 1 && size <= 20 && selected.every((s) => matchesRate(s, selected[0]))) {
      const run = positions.get(selected[0].id)!.run;
      // Stay in the same physical block at exactly the same price and tariff.
      let nearest = Infinity;
      for (let at = 0; at <= run.length - size; at++) {
        const shift = Math.abs(2 * at + size - 1 - min - max);
        if (
          shift >= nearest ||
          gapCount(run.length, at, size) ||
          !matchesRate(run[at], selected[0]) ||
          !fits(run, at, size)
        )
          continue;
        nearest = shift;
        alternative = { seats: run.slice(at, at + size), gaps: 0 };
      }
    }
    return { singles: [...singles], alternative };
  }
  return { suggest, resolve, advice, hasStage };
}
