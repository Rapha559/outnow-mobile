import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { canUsePermission, createSerialTaskQueue, permissionGuidance } from '@/lib/native-permission-policy';
import { getNativeNotifications, readNotificationPermission, type NotificationsModule } from '@/lib/native-notifications';

const ENABLED_KEY = 'outnow_event_reminders_enabled';
const IDS_KEY = 'outnow_event_reminder_ids';
const OWNER_KEY = 'outnow_event_reminder_owner';
const CHANNEL_ID = 'event-reminders';
const serial = createSerialTaskQueue();

export type ReminderTicket = {
  event: { id: string; title: string; date: string; venue: string; location: string; status: string };
};

async function ensureChannel(notifications: NotificationsModule) {
  if (Platform.OS === 'android') {
    await notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Event reminders', importance: notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
    });
  }
}

async function storedIds(): Promise<string[]> {
  const raw = await SecureStore.getItemAsync(IDS_KEY);
  if (!raw) return [];
  try { const ids: unknown = JSON.parse(raw); return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []; }
  catch { return []; }
}

async function clearScheduled() {
  const ids = await storedIds();
  if (!ids.length) return;
  const notifications = await getNativeNotifications();
  if (!notifications) throw new Error('Existing device reminders could not be cleared in this build.');
  const failed: string[] = [];
  for (const id of ids) {
    try { await notifications.cancelScheduledNotificationAsync(id); }
    catch { failed.push(id); }
  }
  if (failed.length) {
    await SecureStore.setItemAsync(IDS_KEY, JSON.stringify(failed));
    throw new Error('Some device reminders could not be cleared. Please try again.');
  }
  await SecureStore.deleteItemAsync(IDS_KEY);
}

async function sameOwner(userId: string) {
  const cached = await SecureStore.getItemAsync('outnow_cached_user');
  if (!cached) return false;
  try { return JSON.parse(cached)?.id === userId; } catch { return false; }
}

async function preferenceEnabled(userId: string) {
  const [enabled, owner] = await Promise.all([SecureStore.getItemAsync(ENABLED_KEY), SecureStore.getItemAsync(OWNER_KEY)]);
  return enabled === '1' && owner === userId;
}

export async function remindersEnabled(userId: string) {
  return preferenceEnabled(userId);
}

async function scheduleForOwner(tickets: ReminderTicket[], userId: string, notifications: NotificationsModule) {
  await clearScheduled();
  const now = Date.now();
  const events = new Map<string, ReminderTicket['event']>();
  for (const ticket of tickets) {
    const eventTime = new Date(ticket.event.date).getTime();
    if (Number.isFinite(eventTime) && eventTime > now && !['CANCELLED', 'COMPLETED'].includes(ticket.event.status)) events.set(ticket.event.id, ticket.event);
  }
  const ids: string[] = [];
  try {
    for (const event of events.values()) {
      for (const reminder of [{ hours: 24, label: 'Tomorrow' }, { hours: 2, label: 'Starting soon' }]) {
        const triggerAt = new Date(event.date).getTime() - reminder.hours * 60 * 60 * 1000;
        if (triggerAt <= now + 30000) continue;
        if (!await sameOwner(userId)) throw new Error('Account changed; reminders were not enabled.');
        const id = await notifications.scheduleNotificationAsync({
          content: {
            // Avoid disclosing ticket/venue details on a locked/shared device.
            title: reminder.label === 'Tomorrow' ? 'OutNow event tomorrow' : 'OutNow event starting soon',
            body: 'Open OutNow Tickets to see your event details.',
            data: { url: '/customer/reminders' },
            sound: 'default',
          },
          trigger: { type: notifications.SchedulableTriggerInputTypes.DATE, date: new Date(triggerAt), channelId: CHANNEL_ID },
        });
        ids.push(id);
        await SecureStore.setItemAsync(IDS_KEY, JSON.stringify(ids));
      }
    }
    return ids.length;
  } catch (error) {
    // Cancel every successfully scheduled ID even if secure storage failed.
    const failed: string[] = [];
    for (const id of ids) {
      try { await notifications.cancelScheduledNotificationAsync(id); } catch { failed.push(id); }
    }
    if (failed.length) await SecureStore.setItemAsync(IDS_KEY, JSON.stringify(failed)).catch(() => undefined);
    else await SecureStore.deleteItemAsync(IDS_KEY).catch(() => undefined);
    throw error;
  }
}

export function enableEventReminders(tickets: ReminderTicket[], userId: string) {
  return serial(async () => {
    if (!await sameOwner(userId)) throw new Error('Please sign in again.');
    const notifications = await getNativeNotifications();
    if (!notifications) throw new Error('Event reminders are unavailable in this build.');
    await ensureChannel(notifications);
    const permission = await readNotificationPermission(notifications, true);
    if (!canUsePermission(permission)) throw new Error(permissionGuidance('Notifications', permission));
    if (!await sameOwner(userId)) throw new Error('Account changed; reminders were not enabled.');
    try {
      const count = await scheduleForOwner(tickets, userId, notifications);
      await SecureStore.setItemAsync(OWNER_KEY, userId);
      await SecureStore.setItemAsync(ENABLED_KEY, '1');
      return count;
    } catch (error) {
      await SecureStore.setItemAsync(ENABLED_KEY, '0').catch(() => undefined);
      await clearScheduled().catch(() => undefined);
      throw error;
    }
  });
}

export function disableEventReminders() {
  return serial(async () => {
    await SecureStore.setItemAsync(ENABLED_KEY, '0');
    await SecureStore.deleteItemAsync(OWNER_KEY);
    await clearScheduled();
  });
}

export function syncEventReminders(tickets: ReminderTicket[], userId: string) {
  return serial(async () => {
    if (!await sameOwner(userId)) return 0;
    // Old unscoped reminders or those belonging to another account are
    // removed rather than inherited by the newly signed-in user.
    if (!await preferenceEnabled(userId)) { await clearScheduled(); return 0; }
    const notifications = await getNativeNotifications();
    if (!notifications) return 0;
    const permission = await readNotificationPermission(notifications, false);
    if (!canUsePermission(permission)) { await clearScheduled(); return 0; }
    await ensureChannel(notifications);
    return scheduleForOwner(tickets, userId, notifications);
  });
}

/** At session/foreground transitions, cancel reminders with obsolete
 * ownership or revoked permission without requesting anything. */
export function reconcileEventReminderPermission(userId: string) {
  return serial(async () => {
    if (!await sameOwner(userId)) return;
    if (!await preferenceEnabled(userId) || !canUsePermission(await readNotificationPermission())) {
      await clearScheduled();
    }
  });
}
