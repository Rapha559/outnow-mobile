import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { resolveTapMode } from '@/lib/tap-policy';

// An OTA can replace both the manifest and JS. Only the installed production
// build may enable live collection, even if a production update is misrouted.
export const tapMode = resolveTapMode(
  Constants.expoConfig?.extra?.tapMode, process.env.EXPO_PUBLIC_TAP_MODE, __DEV__, Updates.channel,
);
