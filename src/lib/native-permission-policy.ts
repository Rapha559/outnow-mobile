/** Pure, shared permission policy. Never prompt from a background/read-only path. */
export type DevicePermissionState = 'granted' | 'limited' | 'not-determined' | 'denied' | 'blocked' | 'unavailable';
export type PermissionSnapshot = { granted: boolean; canAskAgain: boolean; status: string; accessPrivileges?: 'all' | 'limited' | 'none' };
export function permissionState(permission: PermissionSnapshot | null | undefined): DevicePermissionState {
  if (!permission) return 'unavailable';
  if (permission.accessPrivileges === 'limited') return 'limited';
  if (permission.granted) return 'granted';
  if (!permission.canAskAgain) return 'blocked';
  return permission.status === 'undetermined' ? 'not-determined' : 'denied';
}

export function canUsePermission(state: DevicePermissionState) {
  return state === 'granted' || state === 'limited';
}

export async function resolveDevicePermission<T extends PermissionSnapshot>(
  read: () => Promise<T>,
  request: () => Promise<T>,
  explicitAction = false,
  classify: (value: T) => DevicePermissionState = permissionState,
): Promise<DevicePermissionState> {
  try {
    const current = await read();
    const state = classify(current);
    if (canUsePermission(state) || !explicitAction || !current.canAskAgain || state === 'unavailable') return state;
    return classify(await request());
  } catch {
    return 'unavailable';
  }
}

export function permissionGuidance(feature: string, state: DevicePermissionState): string {
  if (state === 'blocked') return `${feature} is disabled in device settings. Open Settings to allow it, or continue without this feature.`;
  if (state === 'unavailable') return `${feature} is unavailable on this device or in this build.`;
  if (state === 'limited') return `${feature} has limited access on this device.`;
  return `${feature} permission was not granted. You can continue without it.`;
}

/** Serializes native registration/cleanup but does not poison later work on error. */
export function createSerialTaskQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = tail.then(task, task);
    tail = next.catch(() => undefined);
    return next;
  };
}
