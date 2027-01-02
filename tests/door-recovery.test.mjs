import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedDoorSaleNotCreated, createDoorRecovery } from '../src/lib/door-recovery.ts';

const key = 'test_original_sale_001';
const expected = { idempotencyKey: key, totalPence: 1050, ticketCount: 2 };
const completed = { success: true, orderId: 'order-01', totalPence: 1050, state: 'COMPLETED', emailSent: true };

function fixture() {
  const values = new Map();
  const store = {
    async getItemAsync(slot) { return values.get(slot) ?? null; },
    async setItemAsync(slot, value) { values.set(slot, value); },
    async deleteItemAsync(slot) { values.delete(slot); },
  };
  const reopen = (user = 'seller01', event = 'event01', namespace = 'test') =>
    createDoorRecovery(store, user, event, namespace);
  return { store, values, reopen, recovery: reopen() };
}

test('a restart retains only the sale key, amount, count and any bound order in the original scope', async () => {
  const { recovery, reopen, values } = fixture();
  const pending = await recovery.begin(key, 1050, 2);
  assert.deepEqual(await reopen().read(), expected);
  assert.equal(await reopen('other').read(), null);
  assert.equal(await reopen('seller01', 'other').read(), null);
  assert.equal(await reopen('seller01', 'event01', 'production').read(), null);
  const bound = await reopen().bind({ ...pending, buyer: 'private', clientSecret: 'private' }, 'order-01');
  assert.deepEqual(bound, { ...expected, orderId: 'order-01' });
  assert.deepEqual(await reopen().read(), bound);
  assert.deepEqual([...values.values()].map(value => JSON.parse(value)), [bound]);
  assert.match([...values.keys()][0], /^[a-z0-9._-]+$/i);
  await assert.rejects(reopen().bind(bound, 'order-02'));
  await assert.rejects(recovery.clear(pending));
  assert.deepEqual(await reopen().read(), bound);
});

test('competing screens cannot overwrite an open sale or clear a later one', async () => {
  const { recovery, reopen } = fixture();
  const attempts = await Promise.allSettled([recovery.begin(key, 1050, 2), reopen().begin(key + 'b', 1050, 2)]);
  assert.deepEqual(attempts.map(a => a.status), ['fulfilled', 'rejected']);
  await assert.rejects(reopen().begin(key + 'c', 1050, 2));
  await recovery.clear(expected);
  const next = await reopen().begin(key + 'c', 1050, 2);
  await assert.rejects(recovery.clear(expected));
  assert.deepEqual(await recovery.read(), next);
});

test('a status check sends only the original seller key even after the order ID is known', async () => {
  const { recovery, reopen } = fixture();
  const bound = await recovery.bind(await recovery.begin(key, 1050, 2), 'order-01');
  let checks = 0;
  const result = await reopen().check(bound, async (path, options) => {
    checks++;
    assert.equal(path, '/api/box-office/events/event01/terminal-recovery');
    assert.deepEqual(options, { method: 'POST', body: JSON.stringify({ idempotencyKey: key }) });
    return completed;
  });
  assert.equal(checks, 1);
  assert.deepEqual(result, { orderId: 'order-01', totalPence: 1050, state: 'COMPLETED', emailSent: true });
  assert.deepEqual(await reopen().read(), bound);
  await reopen().clear(bound);
  assert.equal(await reopen().read(), null);
});

test('a lost create response can be checked by key, with cancellation cleared only by the caller', async () => {
  const { recovery, reopen } = fixture();
  await recovery.begin(key, 1050, 2);
  const pending = await reopen().read();
  const result = await reopen().check(pending, async () => ({ ...completed, state: 'CANCELLED', emailSent: false }));
  assert.equal(result.state, 'CANCELLED');
  assert.deepEqual(await reopen().read(), pending);
  await recovery.clear(pending);
  assert.equal(await recovery.read(), null);
});

test('ready, processing and review statuses never resume, cancel or unlock another payment', async () => {
  const { recovery, reopen } = fixture();
  const pending = await recovery.begin(key, 1050, 2);
  for (const state of ['READY', 'PROCESSING', 'REVIEW_REQUIRED']) {
    const result = await reopen().check(pending, async () => ({
      ...completed, state, emailSent: false, ...(state === 'READY' ? { canResume: true, canCancel: true } : {}),
    }));
    assert.equal(result.state, state);
    assert.equal('canResume' in result, false);
    await assert.rejects(recovery.begin(key + 'b', 1050, 2));
    assert.deepEqual(await reopen().read(), pending);
  }
});

test('missing, timed-out, unauthorized or inconsistent evidence keeps the exact sale locked', async () => {
  const { recovery, reopen } = fixture();
  const bound = await recovery.bind(await recovery.begin(key, 1050, 2), 'order-01');
  for (const status of [401, 403, 404, 409, 503, undefined]) {
    await assert.rejects(recovery.check(bound, async () => {
      throw Object.assign(new Error('unavailable'), { status, data: { notFound: true } });
    }));
  }
  for (const change of [
    { success: false }, { state: 'REQUIRES_TERMINAL' }, { state: 'UNKNOWN' }, { totalPence: 1051 },
    { ticketCount: 1 }, { orderId: 'order-02' }, { orderId: null }, { currency: 'usd' },
    { clientSecret: 'secret' }, { state: 'CANCELLED' }, { emailSent: 'true' },
    { error: 'Ambiguous' }, { canResume: true }, { notCreated: true }, { idempotencyKey: 'wrong' },
  ]) {
    await assert.rejects(reopen().check(bound, async () => ({ ...completed, ...change })));
  }
  await assert.rejects(recovery.check(bound, async () => null));
  await assert.rejects(recovery.begin(key + 'b', 1050, 2));
  assert.deepEqual(await reopen().read(), bound);
});

test('no query is sent for a stale sale, account, or event', async () => {
  const { recovery, reopen } = fixture();
  const pending = await recovery.begin(key, 1050, 2);
  let requests = 0;
  const request = async () => { requests++; return completed; };
  await assert.rejects(reopen('other').check(pending, request));
  await assert.rejects(reopen('seller01', 'other').check(pending, request));
  await assert.rejects(recovery.check({ ...pending, idempotencyKey: key + 'b' }, request));
  await assert.rejects(recovery.check({ ...pending, ticketCount: 3 }, request));
  assert.equal(requests, 0);
});

test('a failed order binding or deletion leaves the previously persisted key available', async () => {
  const { store, recovery, reopen } = fixture();
  const original = await recovery.begin(key, 1050, 2);
  store.setItemAsync = async () => { throw new Error('unavailable'); };
  await assert.rejects(recovery.bind(original, 'order-01'));
  store.deleteItemAsync = async () => {};
  await assert.rejects(recovery.clear(original));
  assert.deepEqual(await reopen().read(), original);
});

test('malformed and unavailable secure storage, silent write loss and invalid input block checkout', async () => {
  const { recovery, store, reopen } = fixture();
  await assert.rejects(reopen('user.other').begin(key, 1050, 2));
  await assert.rejects(reopen('seller01', '../other').begin(key, 1050, 2));
  for (const args of [['short', 1050, 2], [key, 29, 2], [key, 1e8, 1], [key, 100, 0], [key, 100, 0.5]]) {
    await assert.rejects(recovery.begin(...args));
  }
  store.setItemAsync = async () => {};
  await assert.rejects(recovery.begin(key, 1050, 2));
  for (const raw of ['{', 'null', '{}', JSON.stringify({ ...expected, clientSecret: 'bad' })]) {
    store.getItemAsync = async () => raw;
    await assert.rejects(recovery.read());
    await assert.rejects(recovery.begin(key, 1050, 2));
  }
  store.getItemAsync = async () => { throw new Error('unavailable'); };
  await assert.rejects(reopen().begin(key, 1050, 2));
});

test('only explicit create rejections qualify as not created, never a recovery 404 or ambiguous response', () => {
  const error = (status, data) => Object.assign(new Error('error'), { name: 'ApiRequestError', status, data });
  const rejected = { error: 'Unavailable', success: false, notCreated: true };
  assert.equal(confirmedDoorSaleNotCreated(error(409, rejected)), true);
  assert.equal(confirmedDoorSaleNotCreated(error(400, { error: 'Invalid sale details.', notCreated: true })), true);
  for (const cause of [
    null, new Error('timeout'), error(503, rejected), error(404, { notFound: true, error: 'Missing' }),
    error(409, { ...rejected, state: 'REVIEW_REQUIRED' }), error(409, { ...rejected, orderId: 'other' }),
    error(409, { ...rejected, success: true }), error(400, { ...rejected, notCreated: 'true' }),
    { name: 'ApiRequestError', status: 409, data: rejected },
  ]) assert.equal(confirmedDoorSaleNotCreated(cause), false);
});
