# UK Tap to Pay test bridge

This is a local operator tool for a single synthetic £10 admission plus a 50p booking fee. It runs OutNow's existing authenticated web handlers against a new PostgreSQL fixture. Starting the bridge performs a real **test-mode** Terminal location lookup. Running the phone workflow creates Stripe test objects. No production site, signed-in account, real buyer data, email service or live keys belong in this setup.

## Prerequisites

Use a trusted private workstation, Node 24, PostgreSQL 16 client and server tools, and clean local checkouts of the mobile and web repositories. The verified web revision is `f22526f4a34d5b30e4cdb99d78615f85dbb2993f`. Keep the web directory free of environment files and local credentials. The bridge loads its code and dependencies directly, without starting Next.js.

Use your organisation's private, access-controlled HTTPS proxy at `outnow-tap-qa.<tailnet>.ts.net` pointing to `http://127.0.0.1:47631`. Allow only the operator and authorised test devices. Preserve the request and response headers. Disable proxy request/response logging, redirects, caching and retries. Keep the proxy private. Do not open the PostgreSQL or bridge ports on the network.

Have a dedicated Stripe test account or sandbox, a UK Terminal test location and a server-side test key with access to retrieve the location, create Terminal connection tokens, create and read PaymentIntents, and read charges and refunds. Use a separate key for testing. Never enter the key into the app or a command argument.

## Automated smoke test without a Stripe key

This separate check uses the same clean web checkout with its development dependencies, generated Prisma client and PostgreSQL 16 tools already installed. Run it from the mobile directory **before** starting a device session. Port 56474 must be free. Use an unprivileged OS account. No phone, proxy, configured database, Stripe key or location is needed.

```bash
export OUTNOW_WEB_DIR=/absolute/path/to/clean/outnow
env -i PATH="$PATH" OUTNOW_WEB_DIR="$OUTNOW_WEB_DIR" OUTNOW_TAP_MOCK_SMOKE=yes \
  node --test tests/tap-bridge.integration.mjs
```

The explicit flag enables this test for one run. It rejects ambient database URLs and credentials, creates a fresh temporary loopback cluster, applies the fixture schema and six SQL files, then stops and removes the cluster. The test uses the real mobile pairing, payment and recovery functions with the loopback HTTP bridge and authenticated web routes. It replaces Stripe, the reader, device storage and the private HTTPS transport with test doubles. It loses a successful completion response on purpose, pairs again and checks the original attempt. It expects one order, one ticket, three ledger entries, zero payouts and no email.

## Start one run

Run the following in a fresh private Bash terminal from this mobile project. Use a non-root account and a clean environment without credentials, shell tracing or session recording. Set the web path to the dedicated checkout. Use a different clean database cluster for each device run.

```bash
set -euo pipefail
set +x
umask 077
MOBILE_DIR="$PWD"
export OUTNOW_WEB_DIR=/absolute/path/to/clean/outnow
cd "$OUTNOW_WEB_DIR"
test ! -e .env && test ! -e prisma/.env || exit 1
export TERMINAL3_TEST_ONLY=yes
export DATABASE_URL='postgresql://postgres:terminal3_fixture_only@127.0.0.1:56474/terminal3_fixture?schema=public'
npm ci --ignore-scripts
./node_modules/.bin/prisma generate

scratch=$(mktemp -d)
export PGDATA="$scratch/db"
printf '%s\n' terminal3_fixture_only > "$scratch/fixture-password"
initdb -U postgres --auth-host=scram-sha-256 --auth-local=trust \
  --pwfile="$scratch/fixture-password" -E UTF8 --locale=C
pg_ctl -l "$scratch/postgres.log" -o "-h 127.0.0.1 -p 56474 -c unix_socket_directories=''" -w start
trap 'pg_ctl -m fast -w stop' EXIT
./node_modules/.bin/prisma db push --skip-generate
for name in 20261020_add_seating_foundation 20270101083000_uk_terminal_refunds \
  20270101091500_uk_terminal_payment_recovery 20270101103000_uk_terminal_finance \
  20270101141000_uk_door_delivery 20270101160000_uk_door_shifts
do
  cat "prisma/migrations/$name/migration.sql" || exit 1
  printf '\n'
done | ./node_modules/.bin/prisma db execute --schema prisma/schema.prisma --stdin

cd "$MOBILE_DIR"
node --test tests/tap-sandbox.test.mjs
read -r -p 'UK Stripe Terminal TEST location ID: ' TAP_TEST_LOCATION_ID
read -r -s -p 'Stripe TEST key (hidden): ' TAP_STRIPE_TEST_KEY
printf '\n'
export TAP_TEST_LOCATION_ID TAP_STRIPE_TEST_KEY
node scripts/tap-sandbox.mjs
unset TAP_STRIPE_TEST_KEY TAP_TEST_LOCATION_ID
```

The schema push and six SQL files above are exclusively for a new disposable local cluster. If the port is occupied or startup fails, stop immediately. Never point the commands at a pre-existing service. The password is a fixed test fixture value. The bridge rejects a different database URL, production mode, a non-local database, a populated fixture or a mismatched Stripe location.

## Pair and close

The private terminal displays a 32-character pairing code once. Enter it on the authorised test phone with the private hostname. Follow [the device workflow](uk-tap-to-pay.md). Treat the code as a temporary bearer credential. The session lasts ten minutes. It allows one sale submission and one completion request. Only the original sale key can check status. Reopening the app within that window requires the same bridge and code.

If an attempt is uncertain, check the original sale. Do not repeat the tap or start another sale. If the bridge expires, inspect the original test PaymentIntent in the Stripe test environment and the matching local order before disposing of the cluster. Starting a new bridge cannot recover a previous attempt.

Stop the private proxy, close the dedicated shell to stop PostgreSQL, then securely discard only that run's temporary cluster after reconciliation. The script never resets an existing database. Automated tests use mocked Stripe responses. They cannot confirm NFC, entitlements, device eligibility, a real test-mode network round trip or production readiness.
