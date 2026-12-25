import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { apiRequest } from '@/lib/api';
import { canUsePermission, createSerialTaskQueue, type DevicePermissionState } from '@/lib/native-permission-policy';
import { getNativeNotifications, readNotificationPermission, type NotificationsModule } from '@/lib/native-notifications';

const PUSH_TOKEN_KEY = 'outnow_expo_push_token';
const SESSION_KEY = 'outnow_user_session';
const CHANNEL_ID = 'outnow-updates';
const serial = createSerialTaskQueue();
export type PushRegistrationResult = { state: DevicePermissionState | 'account-disabled' | 'session-changed'; registered: boolean };

async function ensureAndroidChannel(notifications: NotificationsModule) {
  if (Platform.OS !== 'android') return;
  await notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'OutNow updates',
    importance: notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    showBadge: true,
  });
}

async function sameSession(sessionToken: string) {
  return (await SecureStore.getItemAsync(SESSION_KEY)) === sessionToken;
}

async function deactivateKnownDevice(sessionToken: string) {
  const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
  // The server's token-less DELETE disables *every* device for this account.
  // Never use it for a single device's permission change or sign-out.
  if (!token) return;
  await apiRequest('/api/mobile/notifications/push-token', {
    method: 'DELETE', body: JSON.stringify({ token }),
  }, sessionToken);
  await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
}

export function registerRemotePush(sessionToken: string, requestPermission = false): Promise<PushRegistrationResult> {
  return serial(async () => {
    if (!await sameSession(sessionToken)) return { state: 'session-changed', registered: false };
    if (!Device.isDevice || Platform.OS === 'web') return { state: 'unavailable', registered: false };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
    const notifications = await getNativeNotifications();
    if (!projectId || !notifications) return { state: 'unavailable', registered: false };

    // Account preference and OS authorization are independent. Fail closed
    // when preference cannot be read; never obtain a token before checking both.
    const settings = await apiRequest<{ notifications?: { pushNotifications?: boolean } }>('/api/mobile/settings', {}, sessionToken);
    if (settings.notifications?.pushNotifications !== true) {
      await deactivateKnownDevice(sessionToken);
      return { state: 'account-disabled', registered: false };
    }
    if (!await sameSession(sessionToken)) return { state: 'session-changed', registered: false };
    // Android needs a channel before its permission dialog. This is reached
    // only with an enabled account preference and does not request permission.
    await ensureAndroidChannel(notifications);
    const state = await readNotificationPermission(notifications, requestPermission);
    if (!canUsePermission(state)) {
      await deactivateKnownDevice(sessionToken);
      return { state, registered: false };
    }
    if (!await sameSession(sessionToken)) return { state: 'session-changed', registered: false };
    const token = (await notifications.getExpoPushTokenAsync({ projectId })).data;
    if (!await sameSession(sessionToken)) return { state: 'session-changed', registered: false };
    const previous = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
    if (previous && previous !== token) await deactivateKnownDevice(sessionToken);
    // Store before posting so a lost response can still be cleaned up.
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
    await apiRequest('/api/mobile/notifications/push-token', {
      method: 'POST', body: JSON.stringify({ token, platform: Platform.OS }),
    }, sessionToken);
    // No device name, hardware identifiers or location are sent.
    if (!await sameSession(sessionToken)) {
      await deactivateKnownDevice(sessionToken);
      return { state: 'session-changed', registered: false };
    }
    return { state, registered: true };
  });
}

export function unregisterRemotePush(sessionToken: string) {
  return serial(() => deactivateKnownDevice(sessionToken));
}

export async function savedRemotePushToken() {
  return SecureStore.getItemAsync(PUSH_TOKEN_KEY);
}
