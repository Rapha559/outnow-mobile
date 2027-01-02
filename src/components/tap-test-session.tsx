import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BoxOfficeCheckout } from '@/components/box-office-checkout';
import { pairTapTest } from '@/lib/tap-policy';

export function TapTestSession({ mode }: { mode: 'simulated' | 'device' }) {
  const [host, setHost] = useState('');
  const [code, setCode] = useState('');
  const [session, setSession] = useState<Awaited<ReturnType<typeof pairTapTest>> | null>(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const pairing = useRef(false);

  async function pair() {
    if (pairing.current) return;
    pairing.current = true;
    setWorking(true);
    setError('');
    try {
      setSession(await pairTapTest(mode, host.trim(), code.trim()));
      setCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not pair the test session.');
    } finally {
      pairing.current = false;
      setWorking(false);
    }
  }
  if (session) return <SafeAreaProvider><BoxOfficeCheckout {...session} mode={mode} onBack={() => setSession(null)} /></SafeAreaProvider>;
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Text style={styles.label}>UK BOX OFFICE · TEST ONLY</Text>
    <Text style={styles.heading}>{mode === 'device' ? 'Test this phone' : 'Simulate a payment'}</Text>
    <Text style={styles.copy}>{mode === 'device'
      ? 'Use a Stripe contactless test card only. Never use a personal card or digital wallet.'
      : 'The simulated reader needs no card. This run cannot verify NFC.'}</Text>
    <Text style={styles.copy}>Private test hostname</Text>
    <TextInput autoCapitalize="none" autoCorrect={false} editable={!working} value={host} onChangeText={setHost}
      placeholder="outnow-tap-qa.your-network.ts.net" style={styles.field} accessibilityLabel="Private test hostname" />
    <Text style={styles.copy}>Temporary pairing code</Text>
    <TextInput secureTextEntry autoCorrect={false} autoCapitalize="none" editable={!working} value={code}
      onChangeText={setCode} style={styles.field} accessibilityLabel="Temporary pairing code" />
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <Pressable accessibilityRole="button" disabled={working} onPress={() => void pair()} style={styles.button}>
      {working ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Open test Box Office</Text>}
    </Pressable>
    <Text style={styles.copy}>If interrupted, reconnect to the same session and check the original sale.</Text>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 94, paddingBottom: 56, gap: 14, flexGrow: 1, backgroundColor: '#fff' },
  label: { color: '#6d28d9', fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  heading: { color: '#111827', fontSize: 30, fontWeight: '800' },
  copy: { color: '#475569', fontSize: 16, lineHeight: 23 },
  field: { color: '#111827', borderWidth: 1, borderColor: '#94a3b8', borderRadius: 12, padding: 14, fontSize: 16 },
  error: { color: '#b91c1c' },
  button: { alignItems: 'center', padding: 16, backgroundColor: '#6d28d9', borderRadius: 12 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
