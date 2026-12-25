import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { canUsePermission } from '@/lib/native-permission-policy';
import { getUserLocation, readLocationPermission, type UserLocation } from '@/lib/user-location';

export function useNearbyLocation() {
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const focused = useRef(false);
  const selected = useRef(false);
  const busy = useRef(false);

  const clear = useCallback(() => {
    generation.current++;
    selected.current = false;
    busy.current = false;
    setLocation(null); setLoading(false); setError('');
  }, []);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    // Only re-check a previously selected local result. No location read
    // or permission prompt occurs when entering a discovery screen.
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active' || !selected.current) return;
      const current = generation.current;
      void readLocationPermission(false).then(permission => {
        if (focused.current && current === generation.current && !canUsePermission(permission)) clear();
      });
    });
    return () => { focused.current = false; listener.remove(); clear(); };
  }, [clear]));

  const request = useCallback(async () => {
    if (!focused.current || busy.current) return;
    busy.current = true;
    const current = ++generation.current;
    setLocation(null); setError(''); setLoading(true);
    selected.current = false;
    try {
      const next = await getUserLocation();
      if (focused.current && current === generation.current) {
        selected.current = true;
        setLocation(next);
      }
    } catch (e) {
      if (focused.current && current === generation.current) setError(e instanceof Error ? e.message : 'Unable to determine your area. Search by city instead.');
    } finally {
      if (current === generation.current) { busy.current = false; setLoading(false); }
    }
  }, []);
  return { location, loading, error, request, clear };
}
