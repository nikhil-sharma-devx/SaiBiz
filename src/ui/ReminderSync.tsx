import { useEffect } from 'react';
import { useSession } from '@/state/session';
import { syncReminders } from '@/services/reminders';

/** Keeps phone reminders in step with the data: runs when the app opens and a moment after any change. */
export function ReminderSync() {
  const env = useSession((s) => s.env);
  const version = useSession((s) => s.dataVersion);
  useEffect(() => {
    if (!env) return;
    const t = setTimeout(() => { void syncReminders(env.db).catch(() => undefined); }, 2000);
    return () => clearTimeout(t);
  }, [env, version]);
  return null;
}
