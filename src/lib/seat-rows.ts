import { available, type MapObject, type Seat, type SeatingData } from "./buyer-seats";

// Aisles rotate about the centre of the rectangle, just as they do on the buyer map.
function aisleBox(aisle: MapObject) {
  const radians = (aisle.rotation * Math.PI) / 180;
  const c = Math.cos(radians),
    s = Math.sin(radians);
  const w = aisle.width / 2,
    h = aisle.height / 2;
  return {
    x: aisle.x + w,
    y: aisle.y + h,
    w,
    h,
    c,
    s,
    extentX: Math.abs(w * c) + Math.abs(h * s),
    extentY: Math.abs(w * s) + Math.abs(h * c),
  };
}

function crossesAisle(a: Seat, b: Seat, aisles: ReturnType<typeof aisleBox>[]) {
  const mx = (a.x + b.x) / 2,
    my = (a.y + b.y) / 2;
  const dx = (b.x - a.x) / 2,
    dy = (b.y - a.y) / 2;
  for (const box of aisles) {
    const x = mx - box.x,
      y = my - box.y;
    if (Math.abs(x) > box.extentX + Math.abs(dx) || Math.abs(y) > box.extentY + Math.abs(dy)) continue;
    // Separating axes for a segment and a rectangle: the two sides of
    // the aisle, then the perpendicular to the line joining seat centres.
    const u = dx * box.c + dy * box.s,
      v = dy * box.c - dx * box.s;
    if (Math.abs(x * box.c + y * box.s) > box.w + Math.abs(u)) continue;
    if (Math.abs(y * box.c - x * box.s) > box.h + Math.abs(v)) continue;
    if (Math.abs(x * dy - y * dx) <= box.w * Math.abs(v) + box.h * Math.abs(u)) return true;
  }
  return false;
}

function freeStandard(seat: Seat) {
  return (
    seat.kind === "STANDARD" &&
    available(seat) &&
    Number.isFinite(seat.x) &&
    Number.isFinite(seat.y)
  );
}

// Use actual numeric labels, never response order or a left-to-right sort.
// Missing, custom and ambiguous labels are safe for singles only.
function spacing(row: Seat[]) {
  if (
    row.length < 2 ||
    !row[0].rowLabel?.trim() ||
    !row[0].sectionName.trim() ||
    row.some(
      (s) =>
        !/^\d+$/.test(s.seatNumber ?? "") ||
        !Number.isSafeInteger(Number(s.seatNumber)) ||
        !Number.isFinite(s.x) ||
        !Number.isFinite(s.y),
    )
  )
    return [];
  row.sort((a, b) => Number(a.seatNumber) - Number(b.seatNumber));
  const steps = row.slice(1).map((s, i) => Number(s.seatNumber) - Number(row[i].seatNumber));
  if (steps.includes(0) || new Set(row.map((s) => s.x + "," + s.y)).size !== row.length) return [];
  // A single skip might be an excluded seat. Infer odd/even numbering
  // only from repeated steps of two with consistent parity across the row.
  const step = steps.every((n) => n % 2 === 0) && steps.filter((n) => n === 2).length >= 2 ? 2 : 1;
  const gaps = steps.map((n, i) =>
    n === step ? Math.hypot(row[i + 1].x - row[i].x, row[i + 1].y - row[i].y) : 0,
  );
  return gaps;
}

function lowerMedian(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor((values.length - 1) / 2)] || 0;
}

// Accept smooth curves and rotated blocks. A sharp turn or doubled-back
// numbering is insufficient evidence that the seats follow the same row.
function sharpTurn(a: Seat, b: Seat, c: Seat, length: number, next: number) {
  return (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0.5 * length * next;
}

// Pass the complete, unfiltered snapshot. Sold and non-standard positions
// are physical separators even when they are hidden in the buyer's view.
export function seatRows(data: SeatingData): Seat[][] {
  const sections = new Map<string, Map<string | null, Seat[]>>();
  for (const seat of data.seats) {
    let rows = sections.get(seat.sectionName);
    if (!rows) {
      rows = new Map();
      sections.set(seat.sectionName, rows);
    }
    const row = rows.get(seat.rowLabel);
    if (row) row.push(seat);
    else rows.set(seat.rowLabel, [seat]);
  }
  const aisles = (data.event.objects || []).filter((o) => o.kind === "aisle").map(aisleBox);
  const runs: Seat[][] = [];
  for (const rows of sections.values()) {
    const samples: number[] = [];
    const measured = Array.from(rows.values(), (row) => {
      const gaps = spacing(row);
      const positive = gaps.filter((d) => d > 0);
      for (const d of positive) samples.push(d);
      return { row, gaps, pitch: positive.length > 1 ? lowerMedian(positive) : 0 };
    });
    const typical = samples.length > 1 ? lowerMedian(samples) : 0;
    for (const { row, gaps, pitch } of measured) {
      // A lone numbered pair lacks a pitch reference. Never infer a pair
      // that spans a large portion of the canvas from its labels alone.
      const limit = (pitch || typical) * 1.5 || Math.max(data.event.canvasWidth, data.event.canvasHeight) / 5;
      const joined = gaps.map(
        (distance, i) =>
          distance > 0 &&
          distance <= limit &&
          (!gaps[i - 1] || distance <= gaps[i - 1] * 1.5) &&
          (!gaps[i + 1] || distance <= gaps[i + 1] * 1.5) &&
          freeStandard(row[i]) &&
          freeStandard(row[i + 1]) &&
          !crossesAisle(row[i], row[i + 1], aisles),
      );
      let run: Seat[] = [];
      for (let i = 0; i < row.length; i++) {
        if (!freeStandard(row[i])) continue;
        if (
          !joined[i - 1] ||
          (joined[i - 2] && sharpTurn(row[i - 2], row[i - 1], row[i], gaps[i - 2], gaps[i - 1])) ||
          (joined[i] && sharpTurn(row[i - 1], row[i], row[i + 1], gaps[i - 1], gaps[i]))
        ) {
          run = [];
          runs.push(run);
        }
        run.push(row[i]);
      }
    }
  }
  return runs;
}
