import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

import { apiRequest, ApiRequestError } from '@/lib/api';
import { estimateTicket, validBps, type FeePair } from '@/lib/event-fees';
import { isCountry, MARKET_CONFIG, nativeMoneyFromMinor } from '@/lib/international-market';

type Ticket = { name: string; price: number | string };
type Quote = { success: true; feePreview: FeePair; currency: string; tickets: Ticket[] };

export function useEventFees(token: string | null | undefined, query: string | null, revision?: object) {
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    query: string; revision?: object; attempt: number; token: string; quote: Quote | null;
  }>();
  const [accepted, setAccepted] = useState<Quote>();
  useEffect(() => {
    if (!token || !query) return;
    let active = true;
    const context = { token, query, revision, attempt };
    apiRequest<Quote>('/api/mobile/promoter/events/fee-preview?' + query, {}, token)
      .then(quote => {
        const pair = quote?.feePreview;
        if (!quote?.success || !pair || !validBps(pair.bookingBps) || !validBps(pair.commissionBps) ||
            typeof pair.locked !== 'boolean' || (pair.country !== null && !isCountry(pair.country)) ||
            !Array.isArray(quote.tickets) || !['GBP','NGN','EUR','USD','CAD'].includes(quote.currency)) throw Error();
        if (active) setResponse({ ...context, quote });
      })
      .catch(() => { if (active) setResponse({ ...context, quote: null }); });
    return () => { active = false; };
  }, [attempt, query, revision, token]);

  const quote = response && response.query === query && response.attempt === attempt &&
    response.token === token && response.revision === revision ? response.quote : undefined;
  const retry = () => { setAccepted(undefined); setAttempt(n => n + 1); };
  const checked = Boolean(quote && accepted === quote);
  function message(error: unknown, fallback: string) {
    if (error instanceof ApiRequestError && (error.data as { code?: string } | null)?.code === 'EVENT_FEES_CHANGED') {
      retry();
      return 'Fees changed before submission. Check the updated rates and confirm again.';
    }
    return error instanceof Error ? error.message : fallback;
  }
  return { quote, checked, toggle: () => setAccepted(checked ? undefined : quote ?? undefined), retry, message };
}

export default function EventFeePreview({ fees, tickets, accept = false }: {
  fees: ReturnType<typeof useEventFees>;
  tickets?: Ticket[];
  accept?: boolean;
}) {
  const { quote } = fees;
  const dark = useColorScheme() === 'dark';
  const ink = { color: dark ? '#f1edff' : '#201b36' };
  const accent = { color: dark ? '#cbb6ff' : '#6638b2' };
  const panel = [styles.panel, { backgroundColor: dark ? '#211c32' : '#f5f3ff' }];
  if (!quote) return <View style={panel}>
    {quote === null ? <Pressable accessibilityRole="button" onPress={fees.retry}>
      <Text style={[styles.bold, accent]}>Unable to verify fees. Tap to retry.</Text>
    </Pressable> : <Text style={ink}>Checking event fees…</Text>}
  </View>;
  const pair = quote.feePreview;
  const money = (minor: number) => nativeMoneyFromMinor(minor, quote.currency);
  return <View style={panel}>
    <Text style={[styles.heading, ink]}>{isCountry(pair.country) ? MARKET_CONFIG[pair.country].name : 'Original terms'} · {quote.currency}</Text>
    <Text style={[styles.bold, accent]}>Promoter commission {pair.commissionBps / 100}%</Text>
    <Text style={[styles.bold, accent]}>Buyer booking fee {pair.bookingBps / 100}%</Text>
    <Text style={ink}>{pair.locked ? 'Both rates are locked. Edits and resubmissions keep these terms.' :
      'Both rates lock at first submission for review. Saving a draft leaves them open.'}</Text>
    {(tickets ?? quote.tickets).map((ticket, index) => {
      const amount = estimateTicket(ticket.price, pair);
      return amount ? <View key={index} style={styles.row}>
        <Text style={[styles.bold, ink]}>{ticket.name.trim() || 'Ticket'} · You earn {money(amount.proceeds)}</Text>
        <Text style={ink}>Buyer pays {money(amount.customer)} including {money(amount.booking)} booking fee</Text>
        <Text style={ink}>Commission {money(amount.commission)}</Text>
      </View> : null;
    })}
    <Text style={ink}>Estimates assume one full-price ticket per order. Fees are rounded per order after discounts.</Text>
    {accept && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: fees.checked }} onPress={fees.toggle} style={styles.row}>
      <Text style={[styles.bold, accent]}>{fees.checked ? '☑' : '☐'} I accept the promoter terms and these fees.</Text>
    </Pressable>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { marginVertical: 14, padding: 16, gap: 8, borderRadius: 16 },
  heading: { fontSize: 17, fontWeight: '800' },
  bold: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  row: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#a493c4', paddingTop: 10, gap: 4, minHeight: 44 },
});
