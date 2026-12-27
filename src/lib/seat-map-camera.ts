import { fit, type Point, type Rect } from "./buyer-seats";

// Keep the centre in venue coordinates so a resize preserves the point of interest.
export type Camera = { center: Point; zoom: number };
export type Size = { width: number; height: number };
export const MAX_ZOOM = 64;

const padding = 32; // fit() reserves 16 CSS pixels at each edge.
const origin = { x: 0, y: 0 };
const finite = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const zoomLevel = (zoom: number) => limit(finite(zoom, 1), 1, MAX_ZOOM);

function validRect(rect: Rect): Rect {
  return {
    x: finite(rect.x, 0),
    y: finite(rect.y, 0),
    width: Math.max(1, finite(rect.width, 1)),
    height: Math.max(1, finite(rect.height, 1)),
  };
}

function layout(bounds: Rect, size: Size) {
  const world = validRect(bounds);
  // A collapsed or not-yet-measured canvas must still have a positive scale.
  const width = Math.max(padding + 1, finite(size.width, 0));
  const height = Math.max(padding + 1, finite(size.height, 0));
  return { world, width, height, base: fit(world, width, height, 1, origin).scale };
}

function midpoint(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export function fitCamera(bounds: Rect): Camera {
  return { center: midpoint(validRect(bounds)), zoom: 1 };
}

function bounded({ world, width, height, base }: ReturnType<typeof layout>, camera: Camera): Camera {
  const zoom = zoomLevel(camera.zoom);
  const scale = base * zoom;
  const middle = midpoint(world);
  // Centre any axis that fits entirely. Otherwise pan only as far as the outermost seats.
  const dx = Math.max(0, (world.width - (width - padding) / scale) / 2);
  const dy = Math.max(0, (world.height - (height - padding) / scale) / 2);
  return {
    zoom,
    center: {
      x: limit(finite(camera.center.x, middle.x), middle.x - dx, middle.x + dx),
      y: limit(finite(camera.center.y, middle.y), middle.y - dy, middle.y + dy),
    },
  };
}

export function clampCamera(bounds: Rect, size: Size, camera: Camera): Camera {
  return bounded(layout(bounds, size), camera);
}

export function viewFor(bounds: Rect, size: Size, camera: Camera) {
  const frame = layout(bounds, size);
  const { center, zoom } = bounded(frame, camera);
  const scale = frame.base * zoom;
  return { x: frame.width / 2 - center.x * scale, y: frame.height / 2 - center.y * scale, scale };
}

export function zoomAt(bounds: Rect, size: Size, camera: Camera, nextZoom: number, anchor: Point): Camera {
  const frame = layout(bounds, size);
  const current = bounded(frame, camera);
  const zoom = zoomLevel(finite(nextZoom, current.zoom));
  // Preserve the venue point under the pointer unless that would pan past an edge.
  const change = (1 / current.zoom - 1 / zoom) / frame.base;
  return bounded(frame, {
    zoom,
    center: {
      x: current.center.x + finite(anchor.x - frame.width / 2, 0) * change,
      y: current.center.y + finite(anchor.y - frame.height / 2, 0) * change,
    },
  });
}

export function panBy(bounds: Rect, size: Size, camera: Camera, delta: Point): Camera {
  const frame = layout(bounds, size);
  const { center, zoom } = bounded(frame, camera);
  const scale = frame.base * zoom;
  return bounded(frame, {
    zoom,
    center: { x: center.x - finite(delta.x, 0) / scale, y: center.y - finite(delta.y, 0) / scale },
  });
}

export function frameRect(bounds: Rect, size: Size, target: Rect): Camera {
  const frame = layout(bounds, size);
  const rect = validRect(target);
  // A point target has no area. Use a minimum span for scale only, so its
  // centre doesn't move by half a venue unit at maximum magnification.
  const center = midpoint({
    ...rect,
    width: Math.max(0, finite(target.width, 0)),
    height: Math.max(0, finite(target.height, 0)),
  });
  return bounded(frame, {
    zoom: fit(rect, frame.width, frame.height, 1, origin).scale / frame.base,
    center,
  });
}

export function visibleRect(bounds: Rect, size: Size, camera: Camera): Rect {
  const frame = layout(bounds, size);
  const { center, zoom } = bounded(frame, camera);
  const { world, width, height, base } = frame;
  const halfWidth = width / (2 * base * zoom);
  const halfHeight = height / (2 * base * zoom);
  const x = Math.max(world.x, center.x - halfWidth);
  const y = Math.max(world.y, center.y - halfHeight);
  return {
    x,
    y,
    width: Math.min(world.x + world.width, center.x + halfWidth) - x,
    height: Math.min(world.y + world.height, center.y + halfHeight) - y,
  };
}

export function touchFrame(touches: readonly {locationX: number; locationY: number}[]) {
  const [a, b = a] = touches;
  if (!a) return null;
  return {
    point: { x: (a.locationX + b.locationX) / 2, y: (a.locationY + b.locationY) / 2 },
    distance: Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY),
    fingers: touches.length,
  };
}

export function moveCamera(bounds: Rect, size: Size, camera: Camera,
  previous: NonNullable<ReturnType<typeof touchFrame>>, current: typeof previous) {
  if (previous.fingers !== current.fingers) return camera;
  const zoom = previous.distance > 1 && current.distance > 1
    ? camera.zoom * current.distance / previous.distance : camera.zoom;
  return panBy(bounds, size, zoomAt(bounds, size, camera, zoom, previous.point), {
    x: current.point.x - previous.point.x, y: current.point.y - previous.point.y,
  });
}
