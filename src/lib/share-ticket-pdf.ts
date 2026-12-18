import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { API_BASE } from '@/lib/api';

export async function shareTicketPdf(id: string, token: string, ticketNumber: string) {
  if (!await Sharing.isAvailableAsync()) throw new Error('PDF sharing is unavailable on this device.');
  const response = await fetch(`${API_BASE}/api/mobile/tickets/${encodeURIComponent(id)}/download`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' },
    redirect: 'error',
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/pdf')) throw new Error('This ticket cannot be downloaded. Refresh and sign in again if necessary.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 5 || bytes.length > 10 * 1024 * 1024 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') throw new Error('Invalid ticket document.');
  const safe = ticketNumber.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
  const file = new File(Paths.cache, `outnow-ticket-${safe}-${Date.now()}.pdf`);
  try {
    file.create();
    await file.write(bytes);
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save or print ticket' });
  } finally {
    try { if (file.exists) await file.delete(); } catch {}
  }
}
