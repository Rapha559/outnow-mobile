import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MapButton } from '@/components/seat-map';
import SeatingTemplateLibrary from '@/components/seating-template-library';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import type { SeatingTemplate } from '@/lib/seating-templates';

type Setup = { country: string; pricingCurrency: string; seatingTemplates: SeatingTemplate[] };

function close() {
  if (router.canGoBack()) router.back();
  else router.replace('/promoter/dashboard');
}

export default function TemplatesScreen() {
  const { sessionToken, user } = useAuth();
  return sessionToken && user?.role === 'PROMOTER' ? <Library key={user.id} token={sessionToken} /> : null;
}

function Library({ token }: { token: string }) {
  const [templates, setTemplates] = useState<SeatingTemplate[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let ignore = false;
    apiRequest<Setup>('/api/mobile/promoter/events', {}, token).then(setup => {
      if (ignore) return;
      if (setup.country !== 'GB' || setup.pricingCurrency !== 'GBP') {
        setError('Reserved seating is available for UK events only.');
      } else setTemplates(setup.seatingTemplates);
    }).catch(() => { if (!ignore) setError('Unable to load your templates.'); });
    return () => { ignore = true; };
  }, [token, attempt]);

  if (!templates) return <SafeAreaView style={{ flex: 1, gap: 12, padding: 18, backgroundColor: '#090f1d' }}>
    <MapButton title="Back" onPress={close} />
    {error ? <>
      <Text style={{ color: '#fff' }}>{error}</Text>
      <MapButton title="Try again" onPress={() => { setError(''); setAttempt(a => a + 1); }} />
    </> : <ActivityIndicator color="#a598ff" />}
  </SafeAreaView>;

  return <SeatingTemplateLibrary templates={templates} token={token} newEvent onClose={close}
    onSelect={template => router.push({ pathname: '/promoter/create-event', params: { template } })} />;
}
