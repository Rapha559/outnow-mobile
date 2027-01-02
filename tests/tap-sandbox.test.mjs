import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { bridge, configuration, serverFor, verifyLocation } from '../scripts/tap-sandbox.mjs';

const env = {
  DATABASE_URL: 'postgresql://postgres:terminal3_fixture_only@127.0.0.1:56474/terminal3_fixture?schema=public',
  TERMINAL3_TEST_ONLY: 'yes', OUTNOW_WEB_DIR: '/fixture', TAP_TEST_LOCATION_ID: 'tml_fixture',
  TAP_STRIPE_TEST_KEY: ['sk', 'test', 'x'.repeat(24)].join('_'),
};
const identity = { eventId: 'event1', userId: 'seller1', locationId: 'tml_fixture' };
const pairing = 'a'.repeat(32);
const headers = { 'X-OutNow-Tap-Test': '1', 'content-type': 'application/json', authorization: 'Bearer ' + pairing };
const idempotencyKey = 'synthetic_attempt_00001';
const request = { eventId: 'event1', paymentMethod: 'STRIPE_TERMINAL', idempotencyKey,
  expectedTotalPence: 1050, lines: [{ ticketTypeId: 'type1', quantity: 1 }] };

function setup(extra = {}, expired = false) {
  const calls = [];
  const route = name => async req => {
    calls.push({ name, auth: req.headers.get('authorization'), data: await req.text() });
    return Response.json({ success: true });
  };
  const handle = bridge({
    sale: route('sale'), status: route('status'), token: route('token'), complete: route('complete'),
    prisma: { order: { findFirst: async ({ where }) => where.id === 'mine' && where.soldByUserId === 'seller1' &&
      where.eventId === 'event1' && where.boxOfficeIdempotencyKey === idempotencyKey ? { id: 'mine' } : null } },
    ...extra,
  }, { ...identity, expiresAt: Date.now() + (expired ? -1 : 30000), pairing, bearer: 'local', ticketTypeId: 'type1' });
  const call = (path, data, other = {}) => handle(new Request('http://localhost/api/box-office/' + path, {
    headers: { ...headers, ...other }, method: data ? 'POST' : 'GET', body: JSON.stringify(data),
  }));
  return { call, handle, calls };
}

test('only accepts the dedicated loopback fixture and a separate test key', () => {
  assert.equal(configuration(env).locationId, 'tml_fixture');
  for (const bad of [{ DATABASE_URL: env.DATABASE_URL + '&schema=x' }, { TERMINAL3_TEST_ONLY: '' }, { VERCEL: '1' },
    { NODE_ENV: 'production' }, { STRIPE_SECRET_KEY: 'configured' }, { TAP_STRIPE_TEST_KEY: 'not-a-test-key' },
    { TAP_TEST_LOCATION_ID: 'other' }, { RESEND_API_KEY: 'configured' }]) {
    assert.throws(() => configuration({ ...env, ...bad }));
  }
});

test('requires a matching, active GB test location returned by Stripe', async () => {
  const check = data => verifyLocation({ terminal: { locations: { retrieve: async () => ({
    id: identity.locationId, object: 'terminal.location', livemode: false, address: { country: 'GB' }, ...data,
  }) } } }, identity.locationId);
  await check({});
  for (const bad of [{ id: 'tml_other' }, { deleted: true }, { livemode: true }, { address: { country: 'US' } }]) {
    await assert.rejects(check(bad));
  }
});

test('pairing returns only test identifiers and rejects web requests, expired and invalid authorisation', async () => {
  const { call } = setup();
  const session = await call('tap-test-session');
  assert.deepEqual(await session.json(), { mode: 'stripe_test', ...identity });
  for (const bad of [{ authorization: 'Bearer wrong' }, { 'X-OutNow-Tap-Test': '0' }, { cookie: 'a=b' }, { origin: 'https://example.invalid' }]) {
    const res = await call('tap-test-session', undefined, bad);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('X-OutNow-Tap-Test'), '1');
  }
  assert.equal((await setup({}, true).call('tap-test-session')).status, 401);
});

test('no other event, checkout, refund, cancellation, buyer identity or different price is accepted', async () => {
  const { call, calls } = setup();
  for (const path of ['sales/mine/refund', 'sales/mine/cancel', 'checkout', 'terminal/connection-token']) {
    assert.equal((await call(path, { eventId: 'other' })).status, 403);
  }
  for (const bad of [{ eventId: 'other' }, { expectedTotalPence: 1 }, { paymentMethod: 'FREE' },
    { customerName: 'personal' }, { customerEmail: 'private@example.invalid' }, { readerId: 'unknown' },
    { lines: [{ ticketTypeId: 'type1', quantity: 2 }] }]) {
    assert.equal((await call('sales', { ...request, ...bad })).status, 403);
  }
  assert.equal(calls.length, 0);
});

test('forwards local bearer only, permits key-only recovery and matching actor completion once', async () => {
  const { call, calls } = setup();
  assert.ok((await call('terminal/connection-token', { eventId: 'event1' })).ok);
  assert.ok((await call('sales', { ...request, customerName: '', customerEmail: '' })).ok);
  assert.equal((await call('sales', request)).status, 409);
  for (const data of [{ idempotencyKey: 'other' }, { orderId: 'mine' }, { idempotencyKey, resume: true }]) {
    assert.equal((await call('events/event1/terminal-recovery', data)).status, 403);
  }
  assert.ok((await call('events/event1/terminal-recovery', { idempotencyKey })).ok);
  assert.equal((await call('sales/other/complete', {})).status, 403);
  assert.ok((await call('sales/mine/complete', {})).ok);
  assert.equal((await call('sales/mine/complete', {})).status, 403);
  assert.deepEqual(calls.map(x => x.name), ['token', 'sale', 'status', 'complete']);
  assert.ok(calls.every(x => x.auth === 'Bearer local'));
  assert.deepEqual(JSON.parse(calls[1].data), request);
});

test('an ambiguous sale cannot be replayed or replaced, and errors stay private', async () => {
  const { call } = setup({ sale: async () => { throw Error('sensitive error'); } });
  const result = await call('sales', request);
  assert.equal(result.status, 503);
  assert.doesNotMatch(await result.text(), /sensitive/);
  assert.equal((await call('sales', { ...request, idempotencyKey: idempotencyKey + '2' })).status, 409);
  assert.ok((await call('events/event1/terminal-recovery', { idempotencyKey })).ok);
});

test('loopback HTTP does not cache credentials, rejects queries and oversized bodies', async t => {
  const server = serverFor(setup().handle).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/box-office/';
  const res = await fetch(base + 'tap-test-session', { headers });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal((await fetch(base + 'tap-test-session?a=b', { headers })).status, 400);
  assert.equal((await fetch(base + 'sales', { method: 'POST', headers, body: 'a'.repeat(2100) })).status, 400);
});
