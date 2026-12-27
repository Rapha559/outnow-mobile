export type Seat = {
  id: string;
  sectionName: string;
  rowLabel: string | null;
  seatNumber: string | null;
  x: number;
  y: number;
  kind: string;
  price: number;
  status: "AVAILABLE" | "HELD" | "SOLD" | "BLOCKED";
  ticketTypeId: string | null;
  ticketTypeName: string | null;
  maxPerOrder?: number | null;
};

export type MapObject = {
  kind: "stage" | "aisle" | "entrance" | "exit" | "access" | "bar" | "toilet";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};
export type SeatingData = {
  event: {
    id: string;
    pricingCurrency: string;
    canvasWidth: number;
    canvasHeight: number;
    objects?: MapObject[];
  };
  seats: Seat[];
};

export function seatLabel(seat: Seat) {
  if (seat.kind === "TABLE" && (!seat.rowLabel || seat.rowLabel.toLowerCase() === "table"))
    return [seat.sectionName, "Table " + (seat.seatNumber || "")].join(" · ").trim();
  const row = seat.rowLabel ? "Row " + seat.rowLabel : "No row";
  const number = seat.kind === "TABLE" ? "Table " : "Seat ";
  return [seat.sectionName, row, seat.seatNumber ? number + seat.seatNumber : "No number"].join(" · ");
}

export function kindLabel(kind: string) {
  if (kind === "ACCESSIBLE") return "Accessible";
  if (kind === "COMPANION") return "Companion";
  if (kind === "TABLE") return "Table";
  return "Standard";
}

export function available(seat: Seat) {
  return seat.status === "AVAILABLE" && !!seat.ticketTypeId && priceMinor(seat.price) !== null &&
    Number.isSafeInteger(seat.maxPerOrder) && (seat.maxPerOrder ?? 0) > 0;
}

export function availabilityLabel(seat: Seat) {
  if (available(seat)) return "Available";
  if (seat.status === "HELD") return "Held";
  if (seat.status === "SOLD") return "Sold";
  return "Unavailable";
}

// Revalidate the buyer's actual choice, not just its ID. A price or type change needs a new selection.
export function unchangedSeats(selected: Seat[], fresh: Seat[]) {
  const wanted = new Set(selected.map((s) => s.id));
  const latest = new Map(fresh.filter((s) => wanted.has(s.id)).map((s) => [s.id, s]));
  return selected.filter((s) => {
    const next = latest.get(s.id);
    return (
      next &&
      available(next) &&
      next.price === s.price &&
      next.ticketTypeId === s.ticketTypeId &&
      next.ticketTypeName === s.ticketTypeName &&
      next.x === s.x && next.y === s.y && next.kind === s.kind &&
      next.sectionName === s.sectionName &&
      next.rowLabel === s.rowLabel &&
      next.seatNumber === s.seatNumber
    );
  });
}

export function companionWithoutAccess(seats: Seat[]) {
  const sections = new Set(seats.filter((s) => s.kind === "ACCESSIBLE").map((s) => s.sectionName));
  return seats.find((s) => s.kind === "COMPANION" && !sections.has(s.sectionName));
}

export type Filters = { section: string; row: string; kind: string; availableOnly: boolean };
export const emptyFilters: Filters = { section: "", row: "", kind: "", availableOnly: false };
export type Point = { x: number; y: number };
export type Rect = Point & { width: number; height: number };
// Fit the original aspect ratio without moving edge seats or cropping very wide venues.
export function fit(bounds: Rect, width: number, height: number, zoom: number, offset: Point) {
  const scale = Math.min((width - 32) / bounds.width, (height - 32) / bounds.height) * zoom;
  const x = width / 2 - (bounds.x + bounds.width / 2) * scale + offset.x;
  const y = height / 2 - (bounds.y + bounds.height / 2) * scale + offset.y;
  return { scale, x, y };
}

export function priceMinor(price: number): number | null {
  const minor = Math.round(price * 100);
  return Number.isSafeInteger(minor) && minor >= 0 && minor / 100 === price ? minor : null;
}

// A suggestion is a single choice. Never silently shrink it to a partial group.
export function reviewSelection(selected: Seat[], fresh: Seat[]) {
  if (!selected.length || selected.length > 20 || new Set(selected.map(s => s.id)).size !== selected.length)
    return [];
  if (unchangedSeats(selected, fresh).length !== selected.length) return [];
  const byId = new Map(fresh.map(s => [s.id, s]));
  const next = selected.map(s => byId.get(s.id)!);
  const counts = new Map<string, number>();
  for (const seat of next) counts.set(seat.ticketTypeId!, (counts.get(seat.ticketTypeId!) ?? 0) + 1);
  return next.every(s => counts.get(s.ticketTypeId!)! <= s.maxPerOrder!) ? next : [];
}

export function holdRequest(seats: Seat[]) {
  return {
    seatIds: seats.map(s => s.id),
    expectedSeats: seats.map(s => ({ id: s.id, ticketTypeId: s.ticketTypeId, unitMinor: priceMinor(s.price) })),
  };
}

export function secondsRemaining(expiresAt: string, now: number) {
  const remaining = Date.parse(expiresAt) - now;
  return Number.isFinite(remaining) ? Math.max(0, Math.ceil(remaining / 1000)) : 0;
}
