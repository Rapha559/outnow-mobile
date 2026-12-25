import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { permissionState, resolveDevicePermission, type DevicePermissionState } from '@/lib/native-permission-policy';

export type NotificationsModule = typeof import('expo-notifications');
let modulePromise: Promise<NotificationsModule | null> | null = null;

export async function getNativeNotifications(): Promise<NotificationsModule | null> {
  if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return null;
  if (!modulePromise) modulePromise = import('expo-notifications').catch(() => null);
  return modulePromise;
}

/** iOS can deliver provisional notifications quietly, without full alerts. */
export function notificationPermissionState(notifications: NotificationsModule, value: Awaited<ReturnType<NotificationsModule['getPermissionsAsync']>>): DevicePermissionState {
  if (Platform.OS === 'ios' && value.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL) return 'limited';
  return permissionState(value);
}

export async function readNotificationPermission(notifications?: NotificationsModule | null, explicitAction = false) {
  const native = notifications ?? await getNativeNotifications();
  if (!native) return 'unavailable' as const;
  return resolveDevicePermission(
    () => native.getPermissionsAsync(),
    () => native.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }),
    explicitAction,
    value => notificationPermissionState(native, value),
  );
}
