type Store = Pick<typeof import('expo-secure-store'), 'getItemAsync' | 'setItemAsync' | 'deleteItemAsync'>;
type Request = (path: string, options: { method: 'POST'; body: string }) => Promise<unknown>;

export type PendingDoorSale = Readonly<{
  idempotencyKey: string;
  totalPence: number;
  ticketCount: number;
  orderId?: string;
}>;

type Status = 'COMPLETED' | 'CANCELLED' | 'READY' | 'PROCESSING' | 'REVIEW_REQUIRED';
type Result = { state: Status; orderId: string; totalPence: number; emailSent: boolean };

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const blocked = 'Unable to verify the original card sale. Check Box Office before taking another payment.';
const statusFields = new Set([
  'success', 'orderId', 'totalPence', 'ticketCount', 'currency', 'state', 'emailSent', 'canResume', 'canCancel',
]);

// Only use for a direct rejection of the initial POST /sales. A recovery 404
// or a missing response cannot establish that the original order was never made.
export function confirmedDoorSaleNotCreated(error: unknown): boolean {
  if (!(error instanceof Error) || error.name !== 'ApiRequestError' ||
      !('status' in error) || typeof error.status !== 'number' || ![400, 403, 404, 409].includes(error.status) ||
      !('data' in error) || !record(error.data)) return false;
  const data = error.data;
  return data.notCreated === true && typeof data.error === 'string' && data.error.trim().length > 0 &&
    (data.success === false || (error.status === 400 && !('success' in data))) &&
    Object.keys(data).every(key => ['error', 'success', 'notCreated'].includes(key));
}

function validated(value: unknown): PendingDoorSale {
  if (!record(value) || !validId(value.idempotencyKey) || value.idempotencyKey.length < 16 ||
      typeof value.totalPence !== 'number' || !Number.isSafeInteger(value.totalPence) ||
      value.totalPence < 30 || value.totalPence > 99_999_999 ||
      typeof value.ticketCount !== 'number' || !Number.isSafeInteger(value.ticketCount) || value.ticketCount < 1 ||
      ('orderId' in value && !validId(value.orderId)) ||
      Object.keys(value).some(key => !['idempotencyKey', 'totalPence', 'ticketCount', 'orderId'].includes(key))) {
    throw new Error(blocked);
  }
  return { idempotencyKey: value.idempotencyKey, totalPence: value.totalPence, ticketCount: value.ticketCount,
    ...(validId(value.orderId) ? { orderId: value.orderId } : {}) };
}

// Multiple mounted screens must not both observe an empty SecureStore slot
// and start different orders while an asynchronous write is in progress.
const busy = new Set<string>();

export function createDoorRecovery(store: Store, userId: string, eventId: string, namespace = 'production') {
  const slot = `outnow.door.v1.${namespace}.${userId}.${eventId}`;

  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (busy.has(slot)) throw new Error(blocked);
    busy.add(slot);
    try {
      return await work();
    } finally {
      busy.delete(slot);
    }
  }

  async function read(): Promise<PendingDoorSale | null> {
    if (![namespace, userId, eventId].every(validId)) throw new Error(blocked);
    try {
      const raw = await store.getItemAsync(slot);
      return raw === null ? null : validated(JSON.parse(raw));
    } catch {
      throw new Error(blocked);
    }
  }

  async function current(expected: PendingDoorSale): Promise<PendingDoorSale> {
    const saved = await read();
    if (!saved || saved.idempotencyKey !== expected.idempotencyKey || saved.orderId !== expected.orderId ||
        saved.totalPence !== expected.totalPence || saved.ticketCount !== expected.ticketCount) throw new Error(blocked);
    return saved;
  }

  async function save(value: PendingDoorSale): Promise<PendingDoorSale> {
    const pending = validated(value);
    await store.setItemAsync(slot, JSON.stringify(pending));
    return current(pending);
  }

  return {
    read,
    // Wait for the durable write before submitting the initial card sale.
    begin: (idempotencyKey: string, totalPence: number, ticketCount: number) => exclusive(async () => {
      if (await read()) throw new Error(blocked);
      return save({ idempotencyKey, totalPence, ticketCount });
    }),
    bind: (pending: PendingDoorSale, orderId: string) => exclusive(async () => {
      const saved = await current(pending);
      if (!validId(orderId) || (saved.orderId && saved.orderId !== orderId)) throw new Error(blocked);
      return save({ ...saved, orderId });
    }),
    // The server always scopes key lookups to the original seller, including
    // for promoters. Never ask for reader credentials, resumption or cancellation.
    check: (pending: PendingDoorSale, request: Request): Promise<Result> => exclusive(async () => {
      const saved = await current(pending);
      const result = await request(`/api/box-office/events/${eventId}/terminal-recovery`, {
        method: 'POST', body: JSON.stringify({ idempotencyKey: saved.idempotencyKey }),
      });
      if (!record(result) || result.success !== true || !validId(result.orderId) ||
          (saved.orderId && result.orderId !== saved.orderId) || result.totalPence !== saved.totalPence ||
          ('ticketCount' in result && result.ticketCount !== saved.ticketCount) ||
          ('currency' in result && result.currency !== 'gbp') || Object.keys(result).some(key => !statusFields.has(key)) ||
          (result.state !== 'READY' && ('canResume' in result || 'canCancel' in result)) ||
          typeof result.emailSent !== 'boolean' || (result.emailSent && result.state !== 'COMPLETED')) {
        throw new Error(blocked);
      }
      const { state, orderId, totalPence, emailSent } = result;
      if (state !== 'COMPLETED' && state !== 'CANCELLED' && state !== 'READY' &&
          state !== 'PROCESSING' && state !== 'REVIEW_REQUIRED') throw new Error(blocked);
      return { state, orderId, totalPence, emailSent };
    }),
    // Call only after a verified completion, verified cancellation, or an
    // explicit notCreated rejection from the original create request.
    clear: (pending: PendingDoorSale) => exclusive(async () => {
      await current(pending);
      await store.deleteItemAsync(slot);
      if (await read()) throw new Error(blocked);
    }),
  };
}
