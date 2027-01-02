import type { Reader } from '@stripe/stripe-terminal-react-native';

export type TapMode = 'device' | 'simulated' | 'live' | 'off';
export type DoorRequest = <T>(path: string, options?: RequestInit) => Promise<T>;

export function resolveTapMode(
  manifest: unknown, bundled: unknown, development: boolean, channel: string | null,
): TapMode | 'blocked' {
  if (manifest !== (bundled || 'off')) return 'blocked';
  if (manifest === 'device' || manifest === 'simulated') {
    // SDK 58 can report an absent native update header as an empty string.
    return channel === null || channel === '' ? manifest : 'blocked';
  }
  if (manifest === 'live' && !development && channel === 'production') return 'live';
  return manifest === 'off' ? 'off' : 'blocked';
}

export function validLocation(value: unknown): value is string {
  return typeof value === 'string' && /^tml_[a-zA-Z0-9]{4,120}$/.test(value);
}

export function requireTapReader(
  reader: Pick<Reader.Type, 'deviceType'|'locationId'|'simulated'|'livemode'> | null | undefined,
  mode: TapMode, locationId: string,
) {
  if (!validLocation(locationId) || mode === 'off' || reader?.deviceType !== 'tapToPay' ||
      reader.locationId !== locationId || reader.simulated !== (mode === 'simulated') ||
      reader.livemode !== (mode === 'live')) {
    throw new Error('Check the Tap to Pay reader, test mode and location before taking payment.');
  }
}

type Pairing = {
  eventId: string;
  userId: string;
  locationId: string;
  request: DoorRequest;
};
const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);

// Only a private tailnet endpoint provisioned for the fixture machine. No generic
// API base override, real user session, production token, automatic retry or fallback.
export async function pairTapTest(
  mode: TapMode, host: string, code: string, send: typeof fetch = fetch,
): Promise<Pairing> {
  if ((mode !== 'device' && mode !== 'simulated') ||
      !/^outnow-tap-qa\.[a-z0-9][a-z0-9-]{0,61}\.ts\.net$/.test(host) ||
      !/^[a-zA-Z0-9_-]{32}$/.test(code)) {
    throw new Error('Use the private test hostname and 32-character pairing code.');
  }
  const base = 'https://' + host;
  async function call<T>(path: string, options: RequestInit = {}): Promise<T> {
    const url = base + path;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await send(url, {
        method: options.method ?? 'GET', body: options.body, redirect: 'error', credentials: 'omit',
        signal: controller.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json',
          'X-OutNow-Tap-Test': '1', Authorization: 'Bearer ' + code },
      });
      if (!response.ok || response.redirected || (response.url && response.url !== url) ||
          response.headers.get('X-OutNow-Tap-Test') !== '1') throw Error();
      return await response.json() as T;
    } catch {
      throw new Error('Test session unavailable. Check the original test sale before retrying.');
    } finally {
      clearTimeout(timeout);
    }
  }
  const info = await call<Record<string, unknown>>('/api/box-office/tap-test-session');
  if (info?.mode !== 'stripe_test' || !validId(info.eventId) || !validId(info.userId) || !validLocation(info.locationId)) {
    throw new Error('A UK Stripe test session is required.');
  }
  const { eventId, userId, locationId } = info;
  const event = '/api/box-office/events/' + eventId;
  const request: DoorRequest = async (path, options) => {
    const method = options?.method ?? 'GET';
    if (path === event && method === 'GET' && !options?.body) return call(path);
    if (method === 'POST' && !options?.body && /^\/api\/box-office\/sales\/[a-zA-Z0-9_-]{1,128}\/complete$/.test(path)) return call(path, options);
    if (method !== 'POST' || typeof options?.body !== 'string') throw Error('Unsupported test action');
    const body = JSON.parse(options.body);
    if (path === '/api/box-office/terminal/connection-token' && body.eventId === eventId ||
        path === '/api/box-office/sales' && body.eventId === eventId &&
        body.paymentMethod === 'STRIPE_TERMINAL' && !body.customerEmail && !body.customerName && !body.customerPhone ||
        path === event + '/terminal-recovery' && Object.keys(body).length === 1 && body.idempotencyKey) {
      return call(path, options);
    }
    throw new Error('Unsupported test action');
  };
  return { eventId, userId, locationId, request };
}
