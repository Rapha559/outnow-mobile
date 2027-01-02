import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Text, View } from 'react-native';

import { BoxOfficeCheckout } from '@/components/box-office-checkout';
import { useAuth } from '@/context/auth-context';
import { apiRequest } from '@/lib/api';
import { tapMode } from '@/lib/tap-build';
import type { DoorRequest } from '@/lib/tap-policy';

export default function BoxOfficeScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const id = Array.isArray(eventId) ? eventId[0] : eventId;
  const { sessionToken, user } = useAuth();
  const request = useCallback<DoorRequest>((path, options) => apiRequest(path, options, sessionToken), [sessionToken]);
  if (!user || !sessionToken || !id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || (tapMode !== 'live' && tapMode !== 'off')) {
    return <View><Text>Choose an event after signing in.</Text></View>;
  }
  return <BoxOfficeCheckout key={user.id + '.' + id} eventId={id} userId={user.id} request={request}
    mode={tapMode} locationId={process.env.EXPO_PUBLIC_STRIPE_TERMINAL_LOCATION_ID || ''} onBack={() => router.back()} />;
}
