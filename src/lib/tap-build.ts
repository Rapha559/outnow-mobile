import Constants from 'expo-constants';
import { resolveTapMode } from '@/lib/tap-policy';

export const tapMode = resolveTapMode(Constants.expoConfig?.extra?.tapMode, process.env.EXPO_PUBLIC_TAP_MODE, __DEV__);
