import { fetch } from 'expo/fetch';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert, Platform } from 'react-native';

import { API_BASE } from '@/lib/api';
import { confirmationFile, evidenceLimit, evidenceType, parseConfirmations, parseReports, type Report } from '@/lib/payout-tools';

const confirmation = API_BASE + '/api/mobile/promoter/payout-confirmation';
const support = API_BASE + '/api/mobile/promoter/gbp-payout-support';

export class PayoutToolError extends Error {}

function confirm(title: string, detail: string, action: string) {
  return new Promise<boolean>(resolve => Alert.alert(title, detail, [
    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
    { text: action, onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

// Bind each operation to the current session. Never retry submissions automatically.
export function payoutDocuments(token: string, session: AbortSignal) {
  async function post(url: string, headers: Record<string, string>, body?: string | Uint8Array<ArrayBuffer>) {
    if (session.aborted || !token) throw Error('Session ended');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 35000);
    session.addEventListener('abort', cancel);
    try {
      const response = await fetch(url, {
        method: 'POST', signal: controller.signal, credentials: 'omit', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, ...headers }, body,
      });
      if (response.status === 429) throw new PayoutToolError('Please wait a minute, then refresh.');
      if (response.status === 400 && headers['X-Revision']) throw new PayoutToolError('The file was rejected. Choose a valid PDF, JPEG or PNG up to 4 MiB.');
      if (response.status === 409) throw new PayoutToolError('This payout has changed. Refresh to see its latest status.');
      if (response.status === 401 || response.status === 403) throw new PayoutToolError('Please sign in again to check this payout.');
      if (!response.ok || response.redirected) throw Error('Request unavailable');
      if (headers.Accept === 'application/pdf') {
        const bytes = new Uint8Array(await response.arrayBuffer());
        return { name: confirmationFile(response.headers, bytes), bytes };
      }
      if (!response.headers.get('content-type')?.startsWith('application/json')) throw Error('Unexpected response');
      return await response.json() as unknown;
    } finally {
      clearTimeout(timer);
      session.removeEventListener('abort', cancel);
    }
  }

  async function submit(headers: Record<string, string>, body: string | Uint8Array<ArrayBuffer>) {
    const response = await post(support, headers, body);
    if (!response || typeof response !== 'object' || !('ok' in response) || response.ok !== true) {
      throw Error('Result unknown');
    }
    return true;
  }
  const json = { 'Content-Type': 'application/json' };
  return {
    confirmations: async () => parseConfirmations(await post(confirmation, { 'X-Confirmation-Action': 'list' })),
    reports: async () => parseReports(await post(support, json, JSON.stringify({ action: 'LIST' }))),
    async share(payoutId: string) {
      if (!await Sharing.isAvailableAsync()) throw new PayoutToolError('PDF sharing is unavailable on this device.');
      const data = await post(confirmation, {
        'X-Confirmation-Action': 'download', 'X-Payout-Id': payoutId, Accept: 'application/pdf',
      }) as { name: string; bytes: Uint8Array };
      if (session.aborted) return;
      const file = new File(Paths.cache, Date.now() + '-' + data.name);
      try {
        file.create();
        await file.write(data.bytes);
        if (!session.aborted) await Sharing.shareAsync(file.uri, {
          mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save or share payout confirmation',
        });
      } finally {
        data.bytes.fill(0);
        try { if (file.exists) await file.delete(); } catch { /* OS-managed temporary cache */ }
      }
    },
    async report(payoutId: string, label: string) {
      if (!await confirm('Report missing payout?', label + '\n\nCheck your bank first. Finance will investigate this payout. This won’t send another payment.', 'Submit report')) return false;
      return submit(json, JSON.stringify({ action: 'REPORT', payoutId, revision: 0 }));
    },
    async upload(row: Report) {
      if (!row.canUpload || session.aborted) return false;
      const picked = await File.pickFileAsync({ mimeTypes: ['application/pdf', 'image/png', 'image/jpeg'] });
      if (picked.canceled) return false;
      const file = picked.result;
      const invalid = new PayoutToolError('Choose one PDF, JPEG or PNG up to 4 MiB.');
      let bytes: Uint8Array<ArrayBuffer> | undefined;
      try {
        if (session.aborted) return false;
        if (!file.size || file.size > evidenceLimit) throw invalid;
        bytes = new Uint8Array(await file.arrayBuffer());
        const mime = evidenceType(bytes);
        if (!mime) throw invalid;
        if (session.aborted || !await confirm('Send evidence to Finance?',
          file.name + ' · £' + row.amount + '\n\nHide account numbers, balances and unrelated transactions first. Finance and the Owner can review this file. OutNow removes it 30 days after upload.',
          'Send file')) return false;
        return await submit({
          'Content-Type': mime, 'X-Payout-Id': row.payoutId, 'X-Revision': String(row.revision),
        }, bytes);
      } finally {
        bytes?.fill(0);
        // iOS imports a temporary copy. Android grants access to the original.
        if (Platform.OS === 'ios') {
          try { if (file.exists) await file.delete(); } catch { /* temporary import */ }
        }
      }
    },
  };
}
