// Explicit workstation-only check. No Stripe credentials or configured database are accepted.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { bridge, seed, serverFor, verifyLocation, webHandlers } from '../scripts/tap-sandbox.mjs';
import { pairTapTest, requireTapReader } from '../src/lib/tap-policy.ts';
import { finishDoorSale } from '../src/lib/door-terminal.ts';
import { createDoorRecovery } from '../src/lib/door-recovery.ts';

const url = 'postgresql://postgres:terminal3_fixture_only@127.0.0.1:56474/terminal3_fixture?schema=public';
const migrations = [
  '20261020_add_seating_foundation',
  '20270101083000_uk_terminal_refunds',
  '20270101091500_uk_terminal_payment_recovery',
  '20270101103000_uk_terminal_finance',
  '20270101141000_uk_door_delivery',
  '20270101160000_uk_door_shifts',
];

function cleanRoot() {
  const env = process.env;
  const unsafe = Object.entries(env).some(([name, value]) =>
    /DATABASE|DIRECT_URL|POSTGRES|^PG[A-Z]|STRIPE|RESEND|VERCEL|^CI$|API_KEY|SECRET|NODE_OPTIONS|NODE_EXTRA_CA_CERTS/i.test(name) ||
    /(?:sk|rk|pk)_live_|postgres(?:ql)?:\/\//i.test(value));
  if (unsafe || !env.OUTNOW_WEB_DIR || (env.NODE_ENV && env.NODE_ENV !== 'test')) {
    throw Error('Use the documented empty environment and a clean web checkout.');
  }
  const web = realpathSync(env.OUTNOW_WEB_DIR);
  for (const path of ['.env', 'prisma/.env', 'node_modules/.prisma/client/.env']) {
    assert.ok(!existsSync(join(web, path)), 'Remove credentials from the test checkout.');
  }
  return web;
}

function disposableDatabase(web, t) {
  const scratch = mkdtempSync(join(tmpdir(), 'outnow-tap-smoke-'));
  const data = join(scratch, 'pg');
  const password = join(scratch, 'password');
  const opts = { cwd: web, env: { PATH: process.env.PATH, HOME: scratch, TMPDIR: scratch,
    LANG: 'C', DATABASE_URL: url, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' } };
  const run = (program, args, input) => execFileSync(program, args, { ...opts, input, stdio: 'pipe', timeout: 60000 });
  const prisma = (args, input) => run(process.execPath, [join(web, 'node_modules/prisma/build/index.js'), ...args], input);
  let running = false;
  t.after(() => {
    if (running || existsSync(join(data, 'postmaster.pid'))) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(scratch, { recursive: true, force: true });
  });
  writeFileSync(password, 'terminal3_fixture_only\n', { mode: 0o600 });
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-host=scram-sha-256', '--auth-local=trust',
    '--pwfile=' + password, '-E', 'UTF8', '--locale=C']);
  // A busy port fails this fresh startup. Never connect to an existing listener.
  run('pg_ctl', ['-D', data, '-l', join(scratch, 'postgres.log'), '-o',
    "-h 127.0.0.1 -p 56474 -c unix_socket_directories=''", '-w', 'start']);
  running = true;
  prisma(['db', 'push', '--skip-generate']);
  const sql = migrations.map(name => readFileSync(join(web, 'prisma/migrations', name, 'migration.sql'), 'utf8'));
  prisma(['db', 'execute', '--schema', 'prisma/schema.prisma', '--stdin'], sql.join('\n'));
}

function stripeDouble(t, stripe) {
  let payment;
  let captured = false;
  const list = (...data) => ({ object: 'list', has_more: false, data });
  t.mock.method(stripe.terminal.locations, 'retrieve', async id => ({
    object: 'terminal.location', id, address: { country: 'GB' }, livemode: false,
  }));
  t.mock.method(stripe.terminal.connectionTokens, 'create', async () => ({ secret: 'mocked' }));
  const create = t.mock.method(stripe.paymentIntents, 'create', async data => {
    assert.deepEqual(data.payment_method_types, ['card_present']);
    assert.equal(data.amount, 1050);
    assert.equal(data.currency, 'gbp');
    payment = { ...data, object: 'payment_intent', id: 'pi_fixture', client_secret: 'pi_fixture_secret_fake',
      status: 'requires_payment_method', payment_method: null, last_payment_error: null, capture_method: 'automatic_async',
      livemode: false, amount_capturable: 0, amount_received: 0, latest_charge: null };
    return payment;
  });
  t.mock.method(stripe.paymentIntents, 'retrieve', async id => {
    assert.equal(id, payment.id);
    return captured ? { ...payment, status: 'succeeded', amount_received: 1050,
      payment_method: 'pm_fixture', latest_charge: 'ch_one' } : payment;
  });
  t.mock.method(stripe.charges, 'list', async () => captured ? list({
    object: 'charge', id: 'ch_one', payment_intent: payment.id, status: 'succeeded', livemode: false, currency: 'gbp',
    amount: 1050, amount_captured: 1050, paid: true, captured: true, payment_method_details: { type: 'card_present' },
    disputed: false, amount_refunded: 0, refunded: false, metadata: payment.metadata,
  }) : list());
  t.mock.method(stripe.refunds, 'list', async () => list());
  const result = status => ({ paymentIntent: { status, amount: 1050, currency: 'gbp', id: payment.id, livemode: false } });
  const reader = {
    retrievePaymentIntent: async secret => {
      assert.equal(secret, payment.client_secret);
      return result('requiresPaymentMethod');
    },
    collectPaymentMethod: async options => {
      assert.equal(options.skipTipping, true);
      return result('requiresConfirmation');
    },
    confirmPaymentIntent: async () => {
      assert.equal(captured, false);
      captured = true;
      return result('succeeded');
    },
  };
  return { create, reader };
}

test('one mobile tap, lost completion and recovery via the real web handlers and PostgreSQL', {
  skip: process.env.OUTNOW_TAP_MOCK_SMOKE !== 'yes' && 'Requires an isolated local PostgreSQL toolchain',
}, async t => {
  const web = cleanRoot();
  disposableDatabase(web, t);
  Object.assign(process.env, {
    DATABASE_URL: url, NODE_ENV: 'test', VERCEL_ENV: 'preview', TERMINAL3_TEST_ONLY: 'yes',
    STRIPE_SECRET_KEY: ['sk', 'test', 'fixture'].join('_'), APP_URL: 'https://fixture.example.invalid',
    PLATFORM_VAT_REGISTERED: 'true', PLATFORM_FEE_VAT_RATE_BPS: '2000', UK_STANDARD_VAT_RATE_BPS: '2000',
  });
  const localFetch = globalThis.fetch;
  const noExternal = () => { throw Error('Network calls are disabled for this smoke test.'); };
  for (const module of [http, https]) {
    t.mock.method(module, 'request', noExternal);
    t.mock.method(module, 'get', noExternal);
  }
  t.mock.method(globalThis, 'fetch', noExternal);
  const handlers = webHandlers(web);
  let server;
  try {
    const { create, reader } = stripeDouble(t, handlers.stripe);
    await verifyLocation(handlers.stripe, 'tml_test');
    const fixture = await seed(handlers, 'tml_test');
    await assert.rejects(seed(handlers, 'tml_test'));
    server = serverFor(bridge(handlers, fixture)).listen(0, '127.0.0.1');
    await once(server, 'listening');
    // This transport stands in for the private TLS proxy. Only the loopback target is contacted.
    const send = async (target, options) => {
      const path = new URL(target).pathname;
      const local = await localFetch('http://127.0.0.1:' + server.address().port + path, { ...options, redirect: 'error' });
      return new Response(await local.text(), { status: local.status, headers: local.headers });
    };
    const pair = () => pairTapTest('simulated', 'outnow-tap-qa.fixture.ts.net', fixture.pairing, send);
    const { eventId, userId, locationId, request } = await pair();
    const slot = new Map();
    const storage = {
      getItemAsync: async key => slot.get(key) ?? null,
      setItemAsync: async (key, value) => slot.set(key, value),
      deleteItemAsync: async key => slot.delete(key),
    };
    const reopen = () => createDoorRecovery(storage, userId, eventId, 'test');
    const recovery = reopen();
    const post = (path, data) => request('/api/box-office/' + path, { method: 'POST', body: JSON.stringify(data) });
    const event = await request('/api/box-office/events/' + eventId);
    assert.equal(event.ticketTypes[0].remaining, 1);
    assert.equal(event.ticketTypes[0].maxPerOrder, 1);
    assert.equal((await post('terminal/connection-token', { eventId })).secret, 'mocked');
    const idempotencyKey = 'synthetic_new_sale_001';
    const pending = await recovery.begin(idempotencyKey, 1050, 1);
    const sale = await post('sales', {
      eventId, lines: [{ ticketTypeId: event.ticketTypes[0].id, quantity: 1 }],
      paymentMethod: 'STRIPE_TERMINAL', expectedTotalPence: 1050, idempotencyKey,
    });
    const bound = await recovery.bind(pending, sale.orderId);
    assert.equal((await recovery.check(bound, request)).state, 'READY');
    const check = async () => requireTapReader({
      deviceType: 'tapToPay', simulated: true, locationId, livemode: false,
    }, 'simulated', locationId);
    let lost = false;
    const loseReply = async order => {
      const result = await post('sales/' + order + '/complete');
      assert.equal(result.state, 'COMPLETED');
      lost = true;
      throw Error('Simulated response loss');
    };
    await assert.rejects(finishDoorSale(sale, 'STRIPE_TERMINAL', 1050, reader, loseReply, false, check, () => {}),
      /Payment unverified/);
    assert.equal(lost, true);
    const next = reopen();
    const old = await next.read();
    assert.deepEqual(old, bound);
    const checked = await next.check(old, (await pair()).request);
    assert.equal(checked.state, 'COMPLETED');
    assert.equal(checked.emailSent, false);
    await next.clear(old);
    assert.equal(await next.read(), null);
    assert.equal(create.mock.callCount(), 1);
    const db = handlers.prisma;
    assert.equal(await db.order.count(), 1);
    assert.equal(await db.ticket.count(), 1);
    assert.equal(await db.paymentLedgerEntry.count(), 3);
    assert.equal(await db.payout.count(), 0);
    assert.equal((await db.order.findFirst()).ticketEmailSentAt, null);
  } finally {
    server?.close();
    server?.closeAllConnections();
    await handlers.prisma.$disconnect();
  }
});
