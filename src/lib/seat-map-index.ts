import { available, type Point, type Rect, type Seat } from "./buyer-seats";

export type SeatSection = {
  name: string;
  bounds: Rect;
  center: Point;
  count: number;
  available: number;
  spacing: number;
};

type Axis = "x" | "y";
type Entry = { seat: Seat; order: number };

function distanceSquared(a: Point, b: Point) {
  const dx = a.x - b.x,
    dy = a.y - b.y;
  return dx * dx + dy * dy;
}

// Sample at most 16 positions per section. The median nearest-neighbour
// distance tolerates aisles and curved rows without comparing every pair.
function typicalSpacing(seats: Seat[]) {
  const count = Math.min(16, seats.length);
  const distances: number[] = [];
  for (let i = 0; i < count; i++) {
    const sample = seats[Math.floor(((i + 0.5) * seats.length) / count)];
    let nearest = Infinity;
    for (const seat of seats) {
      const d = distanceSquared(sample, seat);
      if (d > 0 && d < nearest) nearest = d;
    }
    if (nearest < Infinity) distances.push(Math.sqrt(nearest));
  }
  distances.sort((a, b) => a - b);
  return distances[Math.floor(distances.length / 2)] ?? 12;
}

function describeSection(name: string, seats: Seat[]): SeatSection {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  let x = 0,
    y = 0,
    free = 0;
  for (const seat of seats) {
    left = Math.min(left, seat.x);
    right = Math.max(right, seat.x);
    top = Math.min(top, seat.y);
    bottom = Math.max(bottom, seat.y);
    x += seat.x;
    y += seat.y;
    if (available(seat)) free++;
  }
  // A curved block's centroid can fall in the middle of the pitch.
  const mean = { x: x / seats.length, y: y / seats.length };
  let anchor = seats[0];
  for (const seat of seats) {
    if (distanceSquared(seat, mean) < distanceSquared(anchor, mean)) anchor = seat;
  }
  const spacing = typicalSpacing(seats);
  const pad = Math.max(1, spacing);
  return {
    name,
    count: seats.length,
    available: free,
    center: { x: anchor.x, y: anchor.y },
    spacing,
    bounds: { x: left - pad, y: top - pad, width: right - left + 2 * pad, height: bottom - top + 2 * pad },
  };
}

// First position >= value, or > value for an inclusive right/bottom edge.
function boundary(entries: Entry[], axis: Axis, value: number, afterEqual = false) {
  let lo = 0,
    hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const coordinate = entries[mid].seat[axis];
    if (coordinate < value || (afterEqual && coordinate === value)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function indexSeats(seats: Seat[]) {
  const blocks = new Map<string, Seat[]>();
  const x: Entry[] = [];
  for (const seat of seats) {
    if (!Number.isFinite(seat.x) || !Number.isFinite(seat.y)) continue;
    const block = blocks.get(seat.sectionName);
    if (block) block.push(seat);
    else blocks.set(seat.sectionName, [seat]);
    x.push({ seat, order: x.length });
  }
  const sections = Array.from(blocks, ([name, block]) => describeSection(name, block));
  const y = x.slice().sort((a, b) => a.seat.y - b.seat.y);
  x.sort((a, b) => a.seat.x - b.seat.x);

  // Search the narrower candidate range. A single row or tall, narrow
  // section still benefits from indexing on the other axis.
  function visit(left: number, top: number, right: number, bottom: number, fn: (entry: Entry) => void) {
    const x0 = boundary(x, "x", left),
      x1 = boundary(x, "x", right, true);
    const y0 = boundary(y, "y", top),
      y1 = boundary(y, "y", bottom, true);
    if (x1 - x0 <= y1 - y0) {
      for (let i = x0; i < x1; i++) {
        if (x[i].seat.y >= top && x[i].seat.y <= bottom) fn(x[i]);
      }
    } else {
      for (let i = y0; i < y1; i++) {
        if (y[i].seat.x >= left && y[i].seat.x <= right) fn(y[i]);
      }
    }
  }

  function within(rect: Rect) {
    const result: Seat[] = [];
    visit(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height, (entry) => result.push(entry.seat));
    return result;
  }

  function nearest(point: Point, maxDistance = Infinity): Seat | undefined {
    if (!(maxDistance >= 0) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    let best = maxDistance * maxDistance;
    let order = Infinity;
    let result: Seat | undefined;
    visit(
      point.x - maxDistance,
      point.y - maxDistance,
      point.x + maxDistance,
      point.y + maxDistance,
      (entry) => {
        const d = distanceSquared(point, entry.seat);
        if (d < best || (d === best && entry.order < order)) {
          result = entry.seat;
          best = d;
          order = entry.order;
        }
      },
    );
    return result;
  }
  return { sections, within, nearest };
}
