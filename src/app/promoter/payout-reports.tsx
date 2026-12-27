import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GbpPayoutHistory, type Payout } from '@/components/gbp-payout-history';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';

type History = { success: true; country: string; currency: string; payouts: Payout[] };
const sterling = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const dates = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});

export default function PayoutReportsScreen() {
  const { user, sessionToken } = useAuth();
  if (!sessionToken || user?.role !== 'PROMOTER') return null;
  return <HistoryScreen key={user.id} token={sessionToken} />;
}

function HistoryScreen({ token }: { token: string }) {
  const [payouts, setPayouts] = useState<Payout[]>();
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setMessage('');
    try {
      const result = await apiRequest<History>('/api/mobile/promoter/payouts', {
        method: 'GET', signal: controller.signal,
      }, token);
      if (controller.signal.aborted) return;
      if (!result?.success || !Array.isArray(result.payouts)) throw Error('Invalid history');
      if (result.country !== 'GB' || result.currency !== 'GBP') {
        setPayouts(undefined);
        setMessage('These reports are available for UK promoters with GBP payouts.');
        return;
      }
      setPayouts(result.payouts);
    } catch {
      if (controller.signal.aborted) return;
      setPayouts(undefined);
      setMessage('Couldn’t load payout history. Check your connection and try again.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      active.current?.abort();
      setPayouts(undefined);
    };
  }, [load]));

  return <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
    <Pressable accessibilityRole="button" style={styles.back}
      onPress={() => router.canGoBack() ? router.back() : router.replace('/promoter/dashboard')}>
      <Text style={styles.backText}>‹  Back to dashboard</Text>
    </Pressable>
    <ScrollView contentContainerStyle={styles.content} refreshControl={
      <RefreshControl refreshing={loading && !!payouts} onRefresh={load} tintColor="#6366f1" />
    }>
      <Text accessibilityRole="header" style={styles.title}>Payout confirmations &amp; reports</Text>
      <View style={styles.card}>
        <Text style={styles.heading}>GBP payout history</Text>
        {loading && !payouts && <ActivityIndicator accessibilityLabel="Loading payout history" color="#6366f1" />}
        {!!message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
        {!!message && <Pressable accessibilityRole="button" onPress={load} style={styles.retry}>
          <Text style={styles.retryText}>Refresh history</Text>
        </Pressable>}
        {payouts?.length === 0 && <Text style={styles.body}>Your payouts will appear here once they start processing.</Text>}
        {!!payouts?.length && <GbpPayoutHistory payouts={payouts} token={token}
          money={value => sterling.format(value)} dateTime={value => dates.format(new Date(value))} />}
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f9fafb' },
  back: { minHeight: 48, paddingHorizontal: 18, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 16, color: '#1f2937', fontWeight: '700' },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  title: { fontSize: 27, fontWeight: '800', color: '#111827' },
  heading: { fontSize: 17, fontWeight: '700', color: '#111827' },
  card: { backgroundColor: '#fff', borderColor: '#e5e7eb', borderWidth: 1, borderRadius: 18, padding: 16, gap: 8 },
  body: { color: '#4b5563', fontSize: 14, lineHeight: 21 },
  retry: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 12, backgroundColor: '#4f46e5' },
  retryText: { color: '#fff', fontWeight: '700' },
});
