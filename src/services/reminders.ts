import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Db, Row } from '@/db/types';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { planReminders } from '@/domain/reminderPlan';
import { moneyToPay } from '@/repos/ownerQueries';

/**
 * Phone reminders for payments that fall due. They are scheduled on the device (no server), so they are rebuilt whenever your data changes
 * or the app opens. Turning the setting off removes every scheduled reminder.
 */

const KEY = 'notify';
const CHANNEL = 'payment-reminders';

// Show a reminder as a banner even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function remindersEnabled(db: Db): Promise<boolean> {
  const r = await db.first<Row>(`SELECT value FROM app_settings WHERE key=? AND deleted_at IS NULL`, [KEY]);
  if (!r) return false;
  try { return !!(JSON.parse(String(r.value)) as { enabled?: boolean }).enabled; } catch { return false; }
}

async function persist(env: StoreEnv, enabled: boolean): Promise<void> {
  const existing = await env.db.first<Row>(`SELECT id FROM app_settings WHERE key=? AND deleted_at IS NULL`, [KEY]);
  await saveRow(env, 'app_settings', { id: existing?.id as string | undefined, key: KEY, value: { enabled } });
}

async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    // Android 13+ needs the channel to exist before it will ask.
    // The enum is exported by expo-notifications; the lint rule cannot see through its `export *`.
    // eslint-disable-next-line import/namespace
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Payment reminders', importance: Notifications.AndroidImportance.DEFAULT });
  }
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

const localToday = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Replace everything scheduled with a fresh plan from today's data. Safe to call often. */
let chain: Promise<unknown> = Promise.resolve();

/** Runs one reschedule at a time, so two overlapping runs cannot each add the same reminders. */
export function rescheduleReminders(db: Db): Promise<number> {
  const next = chain.then(() => doReschedule(db), () => doReschedule(db));
  chain = next.catch(() => undefined);
  return next;
}

async function doReschedule(db: Db): Promise<number> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  const now = new Date();
  const plan = planReminders(await moneyToPay(db, localToday(now)), now, localToday(now));
  for (const p of plan) {
    await Notifications.scheduleNotificationAsync({
      content: { title: p.title, body: p.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
    });
  }
  return plan.length;
}

/** Turn reminders on (asks permission) or off. Returns the state that ended up in effect. */
export async function setReminders(env: StoreEnv, on: boolean): Promise<{ enabled: boolean; denied: boolean }> {
  if (!on) {
    await persist(env, false);
    await Notifications.cancelAllScheduledNotificationsAsync();
    return { enabled: false, denied: false };
  }
  if (!(await ensurePermission())) return { enabled: false, denied: true };
  await persist(env, true);
  await rescheduleReminders(env.db);
  return { enabled: true, denied: false };
}

/** Called when the app opens or data changes: refresh the schedule only if the user turned reminders on. */
export async function syncReminders(db: Db): Promise<void> {
  if (!(await remindersEnabled(db))) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await rescheduleReminders(db);
}
