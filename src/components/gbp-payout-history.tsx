import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { payoutDocuments, PayoutToolError } from '@/lib/payout-documents';
import { activityLabels, reportLabels, type Report, type Reports } from '@/lib/payout-tools';

export type Payout = {
  id: string;
  amount: number;
  status: string;
  paidAt: string | null;
  createdAt: string;
  statusNote: string | null;
};
type Props = {
  payouts: Payout[];
  token: string;
  money: (value: number) => string;
  dateTime: (value: string) => string;
};
type Client = ReturnType<typeof payoutDocuments>;
type Action = { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; context?: string };

function Button({ label, onPress, disabled, primary, context }: Action) {
  return <Pressable accessibilityRole="button" accessibilityLabel={context ? label + ', ' + context : label}
    accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, primary && styles.primary, (pressed || disabled) && styles.dim]}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
  </Pressable>;
}

function ReportDetails({ report, dateTime, upload, busy }: {
  report: Report; dateTime: Props['dateTime']; upload: () => void; busy: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const label = '£' + report.amount + ', ' + dateTime(report.paidAt);
  return <View style={styles.report}>
    <Text style={styles.strong}>{reportLabels[report.status]}</Text>
    <Text style={styles.meta}>Updated {dateTime(report.updatedAt)}</Text>
    {!!report.message && <Text style={styles.copy}>{report.message}</Text>}
    {report.document && <Text style={styles.meta}>{report.document.expired
      ? 'The previous file has expired.' : 'File access ends ' + dateTime(report.document.expiresAt)}</Text>}
    {report.canUpload ? <>
      <Text style={styles.copy}>Remove account numbers, balances and unrelated transactions. Choose one PDF, JPEG or PNG up to 4 MiB.</Text>
      <Button primary label="Choose evidence" context={label} disabled={busy} onPress={upload} />
    </> : report.status === 'REQUESTED' &&
      <Text style={styles.copy}>Uploads are temporarily unavailable. Refresh later. Please keep bank documents out of email.</Text>}
    {!!report.history.length && <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={'Report history, ' + label} onPress={() => setExpanded(value => !value)} style={styles.toggle}>
      <Text style={styles.strong}>{expanded ? 'Hide history' : 'View report history'}</Text>
    </Pressable>}
    {expanded && report.history.map((entry, index) => <View key={index} style={styles.entry}>
      <Text style={styles.strong}>{activityLabels[entry.action]}</Text>
      <Text style={styles.meta}>{dateTime(entry.at)}</Text>
      {!!entry.note && <Text style={styles.copy}>{entry.note}</Text>}
    </View>)}
  </View>;
}

export function GbpPayoutHistory({ payouts, token, money, dateTime }: Props) {
  const [confirmations, setConfirmations] = useState<Set<string> | null>();
  const [reports, setReports] = useState<Reports | null>();
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState<{ id: string; text: string; error: boolean }>();
  const active = useRef<AbortController | null>(null);
  const reading = useRef(0);
  const working = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    working.current = false;
    setBusy('');
    setFeedback(undefined);
    active.current = controller;
    return () => { controller.abort(); active.current = null; };
  }, [token]);

  const refresh = useCallback(() => {
    const session = active.current;
    if (!session || working.current) return;
    const request = ++reading.current;
    const current = () => !session.signal.aborted && request === reading.current;
    const client = payoutDocuments(token, session.signal);
    setConfirmations(undefined);
    setReports(undefined);
    // A missing Stripe match or a failed PDF check must never block a report.
    void client.confirmations().catch(() => null).then(result => { if (current()) setConfirmations(result); });
    void client.reports().catch(() => null).then(result => { if (current()) setReports(result); });
  }, [token]);

  useEffect(() => { refresh(); }, [refresh, payouts]);

  async function perform(id: string, label: string, operation: (client: Client) => Promise<boolean | void>) {
    const session = active.current;
    if (!session || working.current) return;
    working.current = true;
    setBusy(id);
    setFeedback(undefined);
    try {
      const sent = await operation(payoutDocuments(token, session.signal));
      if (sent && !session.signal.aborted) setFeedback({ id, text: label, error: false });
    } catch (error) {
      if (!session.signal.aborted) setFeedback({ id, error: true, text: error instanceof PayoutToolError
        ? error.message : label ? 'We could not confirm the result. Check the report status before trying again.'
          : 'Could not share this PDF. Refresh your payouts and try again.' });
    } finally {
      if (!session.signal.aborted) {
        working.current = false;
        setBusy('');
        refresh();
      }
    }
  }

  function details(row: Report) {
    return <ReportDetails report={row} dateTime={dateTime} busy={!!busy}
      upload={() => void perform(row.payoutId, 'Evidence sent to Finance.', client => client.upload(row))} />;
  }
  function progress(id: string) {
    return busy === id ? <ActivityIndicator accessibilityLabel="Working" color="#6366f1" /> :
      feedback?.id === id && <Text accessibilityRole="alert" style={feedback.error ? styles.error : styles.success}>{feedback.text}</Text>;
  }
  const failed = confirmations === null || reports === null;
  const listed = new Set(payouts.map(item => item.id));
  const older = reports && [...reports.cases.values()].filter(item => !listed.has(item.payoutId));

  return <View style={styles.list}>
    <Text style={styles.copy}>A payout confirmation shows what Stripe sent. Only your bank can confirm when the money arrived.</Text>
    {confirmations === null && reports === null
      ? <Text style={styles.copy}>Confirmations and reports are currently unavailable in the app. You can still find them on the OutNow website under Payouts.</Text>
      : <>
        {confirmations === null && <Text style={styles.error}>Couldn’t check PDF availability.</Text>}
        {reports === null && <Text style={styles.error}>Couldn’t load missing-payout reports.</Text>}
      </>}
    {failed && <Button label="Refresh payout tools" disabled={!!busy} onPress={refresh} />}
    {(confirmations === undefined || reports === undefined) && <Text style={styles.meta}>Checking confirmations and reports…</Text>}
    {payouts.map(item => {
      const date = dateTime(item.paidAt || item.createdAt);
      const label = money(item.amount) + ', ' + date;
      const completed = item.status === 'COMPLETED' && !!item.paidAt && item.amount > 0;
      const report = reports?.cases.get(item.id);
      return <View key={item.id} style={styles.row}>
        <View style={styles.line}>
          <View style={styles.heading}>
            <Text style={styles.strong}>{item.status.replace(/_/g, ' ')}</Text>
            <Text style={styles.meta}>{date}</Text>
          </View>
          <Text style={styles.amount}>{money(item.amount)}</Text>
        </View>
        {!!item.statusNote && <Text style={styles.error}>{item.statusNote}</Text>}
        {completed && confirmations && (confirmations.has(item.id)
          ? <Button primary label="Save or share confirmation" context={label} disabled={!!busy}
              onPress={() => void perform(item.id, '', client => client.share(item.id))} />
          : <Text style={styles.meta}>The PDF will be available when the payout matches Stripe’s records.</Text>)}
        {report ? details(report) : completed && reports?.reportable.has(item.id) &&
          <Button label="Report missing payout" context={label} disabled={!!busy}
            onPress={() => void perform(item.id, 'Report sent to Finance.', client => client.report(item.id, label))} />}
        {progress(item.id)}
      </View>;
    })}
    {!!older?.length && <Text style={styles.strong}>Earlier payout reports</Text>}
    {older?.map(row => <View key={row.payoutId} style={styles.row}>
      <Text style={styles.strong}>£{row.amount} · {dateTime(row.paidAt)}</Text>
      {details(row)}
      {progress(row.payoutId)}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: 10, marginTop: 8 },
  row: { gap: 10, borderTopWidth: 1, borderColor: '#e5e7eb', paddingVertical: 14 },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  heading: { flexGrow: 1, flexShrink: 1, gap: 3 },
  strong: { color: '#1f2937', fontSize: 14, fontWeight: '700' },
  amount: { color: '#111827', fontSize: 19, fontWeight: '800', fontVariant: ['tabular-nums'] },
  meta: { color: '#4b5563', fontSize: 13, lineHeight: 19 },
  copy: { color: '#374151', fontSize: 14, lineHeight: 21 },
  button: { minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12 },
  buttonText: { color: '#1f2937', fontWeight: '700', textAlign: 'center', fontSize: 14 },
  primary: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  primaryText: { color: '#fff' },
  dim: { opacity: 0.6 },
  toggle: { justifyContent: 'center', minHeight: 44 },
  report: { gap: 6, padding: 14, paddingBottom: 6, backgroundColor: '#f5f3ff', borderRadius: 12 },
  entry: { gap: 4, paddingVertical: 10, borderTopWidth: 1, borderColor: '#ddd6fe' },
  error: { color: '#b91c1c', lineHeight: 20 },
  success: { color: '#166534', lineHeight: 20 },
});
