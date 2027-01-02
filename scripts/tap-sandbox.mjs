// Developer-only, one synthetic ticket per disposable database. Never imported by the app.
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire, registerHooks } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const database = 'postgresql://postgres:terminal3_fixture_only@127.0.0.1:56474/terminal3_fixture?schema=public';
const prefix = '/api/box-office';
const marker = 'X-OutNow-Tap-Test';
const lifetime = 10 * 60 * 1000;
const port = 47631;

function ensure(ok) {
  if (!ok) throw new Error('Test prerequisite not satisfied.');
}

export function configuration(env) {
  ensure(env.TERMINAL3_TEST_ONLY === 'yes' && env.DATABASE_URL === database);
  ensure(!env.VERCEL && !env.VERCEL_ENV && !env.CI && (!env.NODE_ENV || env.NODE_ENV === 'test'));
  ensure(!env.STRIPE_SECRET_KEY && !env.RESEND_API_KEY && !env.DIRECT_URL && !env.NODE_EXTRA_CA_CERTS);
  ensure(/^(sk|rk)_test_[A-Za-z0-9]{16,}$/.test(env.TAP_STRIPE_TEST_KEY ?? ''));
  ensure(/^tml_[A-Za-z0-9]{4,120}$/.test(env.TAP_TEST_LOCATION_ID ?? ''));
  ensure(env.OUTNOW_WEB_DIR);
  return { root: env.OUTNOW_WEB_DIR, locationId: env.TAP_TEST_LOCATION_ID, key: env.TAP_STRIPE_TEST_KEY };
}

export async function verifyLocation(stripe, locationId) {
  const loc = await stripe.terminal.locations.retrieve(locationId, {}, { timeout: 6000, maxNetworkRetries: 0 });
  ensure(loc?.object === 'terminal.location' && !loc.deleted && loc.id === locationId &&
    loc.livemode === false && loc.address?.country === 'GB');
}

// Only load the trusted checkout. TypeScript is the web project's own dev dependency.
// Node's strip-types loader alone cannot handle TS parameter properties or Next aliases.
export function webHandlers(root) {
  root = realpathSync(root);
  const req = createRequire(join(root, 'package.json'));
  const ts = req('typescript');
  const within = name => name.startsWith(root + sep) && !name.includes(sep + 'node_modules' + sep);
  const hook = registerHooks({
    resolve(name, ctx, next) {
      if (ctx.parentURL?.startsWith('file:') && within(fileURLToPath(ctx.parentURL)) &&
          (name.startsWith('@/') || name.startsWith('.'))) {
        const base = name.startsWith('@/') ? resolve(root, name.slice(2)) :
          resolve(dirname(fileURLToPath(ctx.parentURL)), name);
        for (const path of [base + '.ts', join(base, 'index.ts')]) {
          if (within(path) && existsSync(path)) return { url: pathToFileURL(path).href, shortCircuit: true };
        }
      }
      return next(name, ctx);
    },
    load(url, ctx, next) {
      if (!url.startsWith('file:') || !url.endsWith('.ts') || !within(fileURLToPath(url))) return next(url, ctx);
      const source = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      }).outputText;
      return { format: 'commonjs', shortCircuit: true, source };
    },
  });
  const route = name => req('./app/api/box-office/' + name + '/route.ts');
  try {
    return {
      prisma: req('./lib/prisma.ts').prisma,
      stripe: req('./lib/stripe.ts').stripe,
      assertDatabase: req('./lib/payments/terminal-order.ts').assertTerminalDatabase,
      createSession: req('./lib/user-session.ts').createUserSession,
      event: route('events/[eventId]').GET,
      token: route('terminal/connection-token').POST,
      sale: route('sales').POST,
      status: route('events/[eventId]/terminal-recovery').POST,
      complete: route('sales/[orderId]/complete').POST,
    };
  } finally { hook.deregister(); }
}

export async function seed(handlers, locationId) {
  const { prisma, assertDatabase, createSession } = handlers;
  await assertDatabase(prisma);
  const [db] = await prisma.$queryRaw`SELECT current_database() AS name, host(inet_server_addr()) AS addr,
    host(inet_client_addr()) AS client, current_setting('neon.project_id', true) AS project,
    current_setting('neon.branch_id', true) AS branch`;
  ensure(db.name === 'terminal3_fixture' && db.addr === '127.0.0.1' && db.client === '127.0.0.1' &&
    db.project === null && db.branch === null);
  const id = randomUUID();
  const fixture = await prisma.$transaction(async tx => {
    await tx.$executeRaw`LOCK TABLE "User", "Event", "Order" IN SHARE ROW EXCLUSIVE MODE`;
    for (const model of ['user', 'event', 'order', 'promoter', 'ticket', 'payment', 'payout']) {
      ensure(await tx[model].count() === 0);
    }
    const user = await tx.user.create({ data: {
      name: 'Test seller', role: 'PROMOTER', email: id + '@example.invalid',
    } });
    const promoter = await tx.promoter.create({ data: {
      userId: user.id, businessName: id, preferredTicketCurrency: 'GBP', businessCountry: 'GB',
      payoutCountry: 'GB', isVerified: true, stripeAccountId: 'acct_fixture', stripeOnboardingDone: true,
      stripeChargesEnabled: true, stripePayoutsEnabled: true,
      taxpayerInfo: { create: { accountType: 'COMPANY', taxResidence: 'United Kingdom', confirmed: true,
        legalName: 'Test seller', address: 'Fixture street', city: 'Bristol', postcode: 'BS1 1AA',
        vatRegistered: true, vatNumber: 'GB000000000' } },
    } });
    const event = await tx.event.create({ data: {
      title: 'Stripe test mode only', slug: id, category: { create: { name: id, slug: id } },
      venue: 'Fixture', location: 'Bristol', venueCountry: 'GB', pricingCurrency: 'GBP',
      status: 'PUBLISHED', accessMode: 'PUBLIC', promoter: { connect: { id: promoter.id } },
      date: new Date(Date.now() + 3600000), endDate: new Date(Date.now() + 7200000),
    } });
    const ticket = await tx.ticketType.create({ data: {
      eventId: event.id, name: 'Synthetic admission', price: 10, quantity: 1, maxPerOrder: 1,
    } });
    return { userId: user.id, eventId: event.id, ticketTypeId: ticket.id };
  });
  const expiresAt = Date.now() + lifetime;
  const bearer = await createSession(fixture.userId, new Date(expiresAt));
  return { ...fixture, expiresAt, bearer, locationId, pairing: randomBytes(24).toString('base64url') };
}

function response(data, status = 200) {
  return Response.json(data, { status, headers: { [marker]: '1', 'Cache-Control': 'no-store' } });
}
const deny = (code = 403) => response({ error: 'Test request rejected. Check the original attempt.' }, code);
const fields = (body, list) => body && typeof body === 'object' && !Array.isArray(body) &&
  Object.keys(body).every(name => list.includes(name));

export function bridge(h, fixture) {
  const { pairing, bearer, expiresAt, userId, eventId, locationId, ticketTypeId } = fixture;
  const expected = Buffer.from('Bearer ' + pairing);
  const eventPath = prefix + '/events/' + eventId;
  let attempt = null;
  let completedRequest = false;
  return async function handle(request) {
    try {
      const auth = Buffer.from(request.headers.get('authorization') ?? '');
      if (Date.now() >= expiresAt || request.headers.get(marker) !== '1' || request.headers.has('cookie') ||
          request.headers.has('origin') || request.headers.has('sec-fetch-site') ||
          auth.length !== expected.length || !timingSafeEqual(auth, expected)) return deny(401);
      const url = new URL(request.url);
      if (url.search || url.hash) return deny();
      const path = url.pathname;
      const context = { params: Promise.resolve({ eventId }) };
      let res;
      const local = body => new Request('http://127.0.0.1' + path, {
        method: request.method,
        headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (request.method === 'GET') {
        if (path === prefix + '/tap-test-session') return response({ mode: 'stripe_test', eventId, userId, locationId });
        if (path !== eventPath) return deny();
        res = await h.event(local(), context);
      } else if (request.method === 'POST') {
        const raw = await request.text();
        if (raw && !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return deny();
        const data = raw ? JSON.parse(raw) : {};
        if (path === prefix + '/terminal/connection-token') {
          if (!fields(data, ['eventId']) || data.eventId !== eventId) return deny();
          res = await h.token(local({ eventId }));
        } else if (path === prefix + '/sales') {
          if (attempt) return deny(409);
          if (!fields(data, ['eventId', 'paymentMethod', 'idempotencyKey', 'expectedTotalPence', 'lines',
            'customerName', 'customerEmail', 'customerPhone']) || data.eventId !== eventId || data.paymentMethod !== 'STRIPE_TERMINAL' ||
            (data.customerPhone ?? '') !== '' || (data.customerEmail ?? '') !== '' || (data.customerName ?? '') !== '' ||
            typeof data.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(data.idempotencyKey) ||
            data.expectedTotalPence !== 1050 || !Array.isArray(data.lines) || data.lines.length !== 1 ||
            !fields(data.lines[0], ['ticketTypeId', 'quantity']) || data.lines[0].ticketTypeId !== ticketTypeId ||
            data.lines[0].quantity !== 1) return deny();
          attempt = data.idempotencyKey; // Latch before I/O, including on timeout or failure.
          res = await h.sale(local({ eventId, paymentMethod: 'STRIPE_TERMINAL', idempotencyKey: attempt,
            expectedTotalPence: 1050, lines: [{ ticketTypeId, quantity: 1 }] }));
        } else if (path === eventPath + '/terminal-recovery') {
          if (!attempt || !fields(data, ['idempotencyKey']) || data.idempotencyKey !== attempt) return deny();
          res = await h.status(local({ idempotencyKey: attempt }), context);
        } else {
          const orderId = path.match(/^\/api\/box-office\/sales\/([A-Za-z0-9_-]{1,128})\/complete$/)?.[1];
          if (!orderId || !attempt || completedRequest || !fields(data, [])) return deny();
          const order = await h.prisma.order.findFirst({ where: {
            id: orderId, soldByUserId: userId, eventId, boxOfficeIdempotencyKey: attempt,
            accountingCurrency: 'GBP', salesChannel: 'BOX_OFFICE',
            payment: { is: { method: 'STRIPE_TERMINAL', provider: 'stripe_terminal', currency: 'GBP' } },
          }, select: { id: true } });
          if (order?.id !== orderId || completedRequest) return deny();
          completedRequest = true;
          res = await h.complete(local(), { params: Promise.resolve({ orderId }) });
        }
      } else return deny();
      if (!res.ok) return deny(res.status);
      const body = await res.json();
      if (path === eventPath && (body.event?.id !== eventId || body.feePolicy?.bookingBps !== 500 ||
          body.ticketTypes?.length !== 1 || body.ticketTypes[0]?.id !== ticketTypeId)) return deny(503);
      if (path !== prefix + '/sales' && body.clientSecret) return deny(503);
      return response(body, res.status);
    } catch { return deny(503); }
  };
}

export function serverFor(handle) {
  return createServer({ maxHeaderSize: 4096, requestTimeout: 10000, headersTimeout: 5000 }, async (req, out) => {
    let res;
    try {
      ensure(/^\/[A-Za-z0-9_/-]+$/.test(req.url) && !req.url.includes('//'));
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        ensure(size <= 2048);
        chunks.push(chunk);
      }
      res = await handle(new Request('http://127.0.0.1' + req.url, {
        method: req.method, headers: req.headers, ...(size ? { body: Buffer.concat(chunks) } : {}),
      }));
    } catch { res = deny(400); }
    out.writeHead(res.status, Object.fromEntries(res.headers));
    out.end(await res.text());
  });
}

async function main() {
  ensure(process.stdout.isTTY);
  const cfg = configuration(process.env);
  const root = realpathSync(cfg.root);
  process.chdir(root);
  for (const path of ['.env', 'prisma/.env', 'node_modules/.prisma/client/.env']) ensure(!existsSync(path));
  for (const name of Object.keys(process.env)) {
    if (!['PATH', 'HOME', 'TMPDIR', 'SystemRoot'].includes(name)) delete process.env[name];
  }
  Object.assign(process.env, {
    DATABASE_URL: database, NODE_ENV: 'test', VERCEL_ENV: 'preview', TERMINAL3_TEST_ONLY: 'yes',
    STRIPE_SECRET_KEY: cfg.key, APP_URL: 'https://fixture.example.invalid',
    PLATFORM_VAT_REGISTERED: 'true', PLATFORM_FEE_VAT_RATE_BPS: '2000', UK_STANDARD_VAT_RATE_BPS: '2000',
  });
  const h = webHandlers(root);
  await verifyLocation(h.stripe, cfg.locationId);
  const fixture = await seed(h, cfg.locationId);
  const server = serverFor(bridge(h, fixture));
  const stop = () => {
    server.close();
    server.closeAllConnections();
    h.prisma.$disconnect().finally(() => process.exit(0));
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
  setTimeout(stop, Math.max(1, fixture.expiresAt - Date.now()));
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write('Loopback test bridge on port ' + port + ', expires in 10 minutes. Private pairing code: ' + fixture.pairing + '\n');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  function fail() { process.stderr.write('Test bridge stopped. Check the sandbox prerequisites.\n'); process.exit(1); }
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  for (const name of ['log', 'error', 'warn', 'info', 'debug']) console[name] = () => {};
  main().catch(fail);
}
