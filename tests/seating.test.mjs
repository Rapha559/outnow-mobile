import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

import {
  available, companionWithoutAccess, emptyFilters, holdRequest, reviewSelection, secondsRemaining,
} from '../src/lib/buyer-seats.ts';
import { draftTemplate, searchTemplates } from '../src/lib/seating-templates.ts';

// Metro resolves the extensionless TypeScript imports in the shared venue helpers.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(['./buyer-seats', './seat-rows'].includes(specifier) ? specifier + '.ts' : specifier, context);
  },
});
const { seatGuide } = await import('../src/lib/seat-suggestions.ts');
const { indexSeats } = await import('../src/lib/seat-map-index.ts');
const { fitCamera, frameRect, MAX_ZOOM, moveCamera, panBy, touchFrame, viewFor, visibleRect, zoomAt } =
  await import('../src/lib/seat-map-camera.ts');
hooks.deregister();

function row(size = 6, overrides = {}) {
  return Array.from({ length: size }, (_, i) => ({
    id: 'a' + i, sectionName: 'Main', rowLabel: 'A', seatNumber: String(i + 1), x: 50 + 40 * i, y: 100,
    kind: 'STANDARD', ticketTypeId: 't', ticketTypeName: 'Standard', status: 'AVAILABLE', price: 14.95,
    maxPerOrder: 6, ...overrides,
  }));
}
function guide(seats, objects = []) {
  return seatGuide({ event: { canvasWidth: 300, canvasHeight: 200, objects }, seats });
}
const suggest = (seats, count = 2) => guide(seats).suggest(count, 'best', emptyFilters);

test('library search combines venue, city and template name and leaves the source intact', () => {
  const templates = [{ name: 'Main', venueName: 'Town Hall', city: 'Bristol' }, { name: 'Stalls', city: null }];
  assert.deepEqual(searchTemplates(templates, ' Bristol  HALL maIn '), [templates[0]]);
  assert.deepEqual(searchTemplates(templates, ' '), templates);
  assert.deepEqual(searchTemplates(templates, 'london'), []);
});

test('only non-empty templates from current UK setup may prefill a new draft', () => {
  const templates = [{ id: 'saved', seatCount: 4 }, { id: 'empty', seatCount: 0 }];
  assert.equal(draftTemplate(templates, 'GB', 'saved'), templates[0]);
  for (const id of [undefined, ['saved'], 'foreign', 'empty']) assert.equal(draftTemplate(templates, 'GB', id), undefined);
  assert.equal(draftTemplate(templates, 'NG', 'saved'), undefined);
});

test('offer the central group first and avoid isolating a seat at either edge', () => {
  const seats = row();
  const options = suggest(seats.slice().reverse());
  assert.deepEqual(options[0].seats, seats.slice(2, 4));
  assert.equal(options.length, 3);
  assert.ok(options.every(o => !o.gaps));
  const advice = guide(seats).advice([seats[1], seats[2]]);
  assert.deepEqual(advice.singles, [seats[0]]);
  assert.equal(advice.alternative.gaps, 0);
  assert.ok(advice.alternative.seats.every(s => s.price === seats[1].price));
});

test('never select across an aisle, missing position, separated blocks or numerical ambiguity', () => {
  const aisle = { kind: 'aisle', x: 68, y: 70, width: 4, height: 60, rotation: 0 };
  assert.deepEqual(guide(row(2), [aisle]).suggest(2, 'best', emptyFilters), []);
  for (const patch of [{ x: 260 }, { x: 50 }, { seatNumber: '3' }, { seatNumber: '1' },
    { seatNumber: null }, { sectionName: 'Upper' }, { rowLabel: 'B' }]) {
    const seats = row(2);
    Object.assign(seats[1], patch);
    assert.deepEqual(suggest(seats), []);
  }
  const odds = row(3).map((s, i) => ({ ...s, seatNumber: String(1 + i * 2) }));
  assert.equal(suggest(odds, 3).length, 1);
});

test('automatic groups respect status, seat kind, ticket class, price and capacity', () => {
  for (const patch of [{ status: 'HELD' }, { status: 'SOLD' }, { status: 'BLOCKED' },
    { kind: 'TABLE' }, { kind: 'COMPANION' }, { kind: 'ACCESSIBLE' }, { maxPerOrder: null },
    { maxPerOrder: 1 }, { price: 10 }, { price: 4.004 }, { ticketTypeId: null }, { ticketTypeId: 'vip' }]) {
    const seats = row(3);
    Object.assign(seats[1], patch);
    assert.deepEqual(suggest(seats), []);
  }
  for (const count of [-1, 0, 1.4, 21]) assert.deepEqual(suggest(row(25), count), []);
});

test('lowest-price preference never upsells to avoid a gap', () => {
  const cheap = row(3, { price: 12 });
  const expensive = row(2, { price: 20, rowLabel: 'B', y: 180 }).map(s => ({ ...s, id: 'b' + s.id }));
  const g = guide([...cheap, ...expensive]);
  assert.equal(g.suggest(2, 'price', emptyFilters)[0].seats[0].price, 12);
  assert.equal(g.suggest(2, 'best', emptyFilters)[0].seats[0].price, 20);
});

test('a stale option is rejected as a group and cannot silently change seats, price or quantity', () => {
  const seats = row();
  const option = suggest(seats)[0];
  assert.deepEqual(guide(seats).resolve(option), option.seats);
  for (const patch of [{ price: 15 }, { status: 'HELD' }, { ticketTypeId: 'new' },
    { x: 99 }, { maxPerOrder: 1 }, { seatNumber: '50' }]) {
    const fresh = seats.map(s => s === option.seats[0] ? { ...s, ...patch } : s);
    assert.equal(guide(fresh).resolve(option), null);
    assert.deepEqual(reviewSelection(option.seats, fresh), []);
  }
  assert.deepEqual(reviewSelection([seats[0], seats[0]], seats), []);
  assert.deepEqual(reviewSelection(row(21, { maxPerOrder: 99 }), row(21, { maxPerOrder: 99 })), []);
});

test('manual accessible and companion seats stay selectable together within their section', () => {
  const accessible = row(1, { kind: 'ACCESSIBLE' })[0];
  const companion = row(1, { kind: 'COMPANION', id: 'other' })[0];
  assert.equal(available(accessible), true);
  assert.equal(companionWithoutAccess([companion]), companion);
  assert.equal(companionWithoutAccess([companion, accessible]), undefined);
  assert.equal(companionWithoutAccess([companion, { ...accessible, sectionName: 'Upper' }]), companion);
});

test('explicit holds carry the reviewed per-seat amount in minor units', () => {
  assert.deepEqual(holdRequest(row(1)), { seatIds: ['a0'], expectedSeats: [{ id: 'a0', ticketTypeId: 't', unitMinor: 1495 }] });
  assert.equal(available(row(1, { price: 0 })[0]), true);
  assert.equal(available(row(1, { price: -1 })[0]), false);
});

test('use the server expiry even on first paint and after returning from background', () => {
  const expiry = '2026-01-01T12:10:00Z';
  const end = Date.parse(expiry);
  assert.equal(secondsRemaining(expiry, end - 600000), 600);
  assert.equal(secondsRemaining(expiry, end - 1), 1);
  assert.equal(secondsRemaining(expiry, end + 2), 0);
  assert.equal(secondsRemaining('invalid', end), 0);
});

const size = { width: 350, height: 432 };
const bounds = { x: 0, y: 0, width: 1300, height: 900 };
test('pinch keeps the focal venue point under the fingers and a finger transition does not pan', () => {
  const start = fitCamera(bounds);
  const before = viewFor(bounds, size, start);
  const pinch = r => touchFrame([{ locationX: 150 - r, locationY: 216 }, { locationX: 150 + r, locationY: 216 }]);
  const next = moveCamera(bounds, size, start, pinch(20), pinch(60));
  const after = viewFor(bounds, size, next);
  assert.equal(next.zoom, 3);
  assert.ok(Math.abs((150 - before.x) / before.scale - (150 - after.x) / after.scale) < 1e-6);
  assert.equal(moveCamera(bounds, size, next, pinch(60), touchFrame([{ locationX: 0, locationY: 5 }])), next);
  assert.equal(touchFrame([]), null);
});

test('zoom limits, panning and reset keep the map reachable', () => {
  const fit = fitCamera(bounds);
  const near = zoomAt(bounds, size, fit, 1000, { x: 120, y: 100 });
  assert.equal(near.zoom, MAX_ZOOM);
  const edge = panBy(bounds, size, near, { x: 1e6, y: -1e6 });
  const visible = visibleRect(bounds, size, edge);
  assert.equal(visible.x, 0);
  assert.ok(visible.y + visible.height <= bounds.height);
  assert.deepEqual(zoomAt(bounds, size, edge, 0, { x: 0, y: 0 }), fit);
});

test('an arena index supports section framing, viewport culling and bounded hit testing', () => {
  const seats = Array.from({ length: 10000 }, (_, i) => ({
    ...row(1)[0], id: String(i), x: 10 + (i % 100) * 10, y: 10 + Math.floor(i / 100) * 8,
  }));
  const index = indexSeats(seats);
  const near = frameRect(bounds, size, { x: 10, y: 20, width: 70, height: 20 });
  const visible = index.within(visibleRect(bounds, size, near));
  assert.ok(visible.length > 0 && visible.length < 420);
  assert.equal(index.nearest({ x: 11, y: 10 }, 4), seats[0]);
  assert.equal(index.nearest({ x: 0, y: 0 }, 2), undefined);
  assert.equal(index.sections[0].available, 10000);
});
