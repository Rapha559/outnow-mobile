export const reportLabels = {
  REPORTED: 'Reported',
  INVESTIGATING: 'Under investigation',
  REQUESTED: 'Evidence requested',
  SUBMITTED: 'Evidence submitted',
  REVIEW: 'Awaiting Owner review',
  RESOLVED: 'Resolved',
};

export const activityLabels = {
  REPORT: 'Missing payout reported',
  CLAIM: 'Finance started reviewing',
  REQUEST: 'Evidence requested',
  UPLOAD: 'Evidence submitted',
  SUBMIT: 'Sent for Owner review',
  RETURN: 'Returned to Finance',
  RESOLVE: 'Report resolved',
};

export type Report = {
  payoutId: string;
  revision: number;
  status: keyof typeof reportLabels;
  amount: string;
  paidAt: string;
  updatedAt: string;
  message: string | null;
  canUpload: boolean;
  document: { expired: boolean; expiresAt: string } | null;
  history: { action: keyof typeof activityLabels; at: string; note: string | null }[];
};

export type Reports = { reportable: Set<string>; cases: Map<string, Report> };
type RecordValue = Record<string, unknown>;
function object(value: unknown): value is RecordValue {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function keyOf<T extends object>(map: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(map, value);
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function date(value: unknown) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw Error('Invalid date');
  return value;
}
function ids(values: unknown): Set<string> {
  if (!Array.isArray(values) || !values.every(validId)) throw Error('Invalid payout list');
  return new Set(values);
}

export function parseConfirmations(value: unknown) {
  return ids(object(value) ? value.available : null);
}

export function parseReports(value: unknown): Reports {
  if (!object(value) || !Array.isArray(value.cases) || typeof value.uploadsEnabled !== 'boolean') {
    throw Error('Invalid report list');
  }
  const reportable = ids(value.reportable);
  const cases = new Map<string, Report>();
  for (const item of value.cases as unknown[]) {
    if (!object(item) || !validId(item.payoutId) || cases.has(item.payoutId) ||
        !keyOf(reportLabels, item.status) || typeof item.revision !== 'number' ||
        !Number.isSafeInteger(item.revision) || item.revision < 1 || item.revision >= 2147483647 ||
        typeof item.amount !== 'string' || !/^\d+\.\d{2}$/.test(item.amount) ||
        !Array.isArray(item.history) || !Array.isArray(item.actions)) throw Error('Invalid report');

    // Keep only promoter-facing messages. Never interpret staff actions as permissions.
    const history = item.history.flatMap((entry: unknown) => {
      if (!object(entry) || !keyOf(activityLabels, entry.action)) return [];
      const visible = entry.action === 'REQUEST' || entry.action === 'RESOLVE';
      return [{ action: entry.action, at: date(entry.at), note: visible && typeof entry.note === 'string' ? entry.note : null }];
    });
    reportable.delete(item.payoutId);
    cases.set(item.payoutId, {
      payoutId: item.payoutId, amount: item.amount, revision: item.revision, status: item.status,
      paidAt: date(item.paidAt), updatedAt: date(item.updatedAt), history,
      message: (item.status === 'REQUESTED' || item.status === 'RESOLVED') && typeof item.message === 'string'
        ? item.message : null,
      canUpload: item.status === 'REQUESTED' && value.uploadsEnabled && item.actions.includes('UPLOAD'),
      document: object(item.document)
        ? { expired: item.document.expired === true, expiresAt: date(item.document.expiresAt) } : null,
    });
  }
  return { reportable, cases };
}

export const evidenceLimit = 4 * 1024 * 1024;
function pdf(bytes: Uint8Array) {
  return String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';
}

export function evidenceType(bytes: Uint8Array) {
  if (bytes.length < 16 || bytes.length > evidenceLimit) return null;
  if (pdf(bytes)) return 'application/pdf';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if ([137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) return 'image/png';
  return null;
}

export function confirmationFile(headers: Headers, bytes: Uint8Array) {
  const file = /^attachment; filename="(OutNow-Payout-ON-[A-F0-9]{20}\.pdf)"$/
    .exec(headers.get('content-disposition') ?? '')?.[1];
  if (!file || headers.get('content-type') !== 'application/pdf' ||
      !pdf(bytes) || bytes.length > 10 * 1024 * 1024) throw Error('Invalid confirmation');
  return file;
}
