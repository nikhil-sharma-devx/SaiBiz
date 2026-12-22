import { useCallback, useEffect, useRef, useState } from 'react';
import { showDialog } from './dialog';
import { useFocusEffect, usePreventRemove } from 'expo-router';
import { useSession } from '@/state/session';
import type { Db } from '@/db/types';
import type { StoreEnv } from '@/db/rowStore';
import { toast, toastError } from './toast';

/** Runs a SQLite read and re-runs it whenever local data changes or the screen regains focus. */
export function useDbQuery<T>(fn: (db: Db, env: StoreEnv) => Promise<T>, deps: unknown[] = []): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const env = useSession((s) => s.env);
  const version = useSession((s) => s.dataVersion);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  // Keep the latest query function without making it a dependency (callers pass inline closures).
  // Declared before the fetch effect so it is current whenever that effect runs.
  useEffect(() => { fnRef.current = fn; });

  useFocusEffect(useCallback(() => { setTick((t) => t + 1); }, []));
  useEffect(() => {
    if (!env) return;
    const mine = ++seq.current;
    // Starting a fetch legitimately flips the loading flag; stale results are discarded via `seq`.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fnRef.current(env.db, env)
      .then((d) => { if (mine === seq.current) { setData(d); setError(null); } })
      .catch((e: Error) => { if (mine === seq.current) setError(e.message); })
      .finally(() => { if (mine === seq.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [env, version, tick, ...deps]);
  return { data, loading, error, reload: () => setTick((t) => t + 1) };
}

/** Wraps an async handler so a second tap while the first is still running (for example behind a confirm dialog) does nothing. */
export function useSingleFlight() {
  const running = useRef(false);
  return useCallback(async (fn: () => Promise<void>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    try { await fn(); } finally { running.current = false; }
  }, []);
}

/** Standard guard for service calls: runs, notifies the session (refresh + background sync), shows errors. */
export function useAction() {
  const afterWrite = useSession((s) => s.afterWrite);
  const inFlight = useRef(false);
  return useCallback(async <T,>(fn: () => Promise<T>, opts: { silentError?: boolean } = {}): Promise<T | undefined> => {
    // A second tap while the first save is still running is ignored. Otherwise a double tap saves two records.
    if (inFlight.current) return undefined;
    inFlight.current = true;
    try {
      const r = await fn();
      afterWrite();
      return r;
    } catch (e) {
      if (!opts.silentError) toastError('Could not save', (e as Error).message);
      return undefined;
    } finally {
      inFlight.current = false;
    }
  }, [afterWrite]);
}

/**
 * Reversible delete: runs `doIt` immediately (no confirm dialog), then shows a toast with Undo that runs `undoIt`.
 * Resolves true when the delete succeeded.
 */
export function useUndoable() {
  const run = useAction();
  return useCallback(async (doIt: () => Promise<unknown>, undoIt: () => Promise<unknown>, message: string): Promise<boolean> => {
    const ok = await run(async () => { await doIt(); return true; });
    if (!ok) return false;
    toast(message, { action: { label: 'Undo', onPress: () => { void run(async () => { await undoIt(); return true; }); } } });
    return true;
  }, [run]);
}

export const confirm = (title: string, message: string, confirmLabel = 'Confirm', destructive = false): Promise<boolean> =>
  showDialog({
    title, message, tone: destructive ? 'danger' : 'info',
    actions: [{ key: 'yes', label: confirmLabel, kind: destructive ? 'danger' : 'primary' }, { key: 'no', label: 'Cancel', kind: 'quiet' }],
  }).then((k) => k === 'yes');

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const dmy = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/**
 * Unsaved-changes guard: asks "Keep editing / Discard" when leaving a dirty form.
 * Call the returned `allowLeave()` right before navigating away after a successful save.
 */
export function useDiscardGuard(dirty: boolean): () => void {
  const [allowed, setAllowed] = useState(false);
  // Expo Router's `usePreventRemove`: `repeat()` switches the guard off and replays the blocked action, and the returned
  // `disablePrevention()` switches it off before we navigate ourselves. Replaying the action with `navigation.dispatch`
  // instead re-triggers the guard in an endless loop, which crashed the app after every save.
  const disablePrevention = usePreventRemove(dirty && !allowed, ({ repeat }) => {
    void showDialog({
      title: 'Leave without saving?', message: 'You have changes that are not saved yet. If you leave now they will be lost.',
      tone: 'warning', icon: 'content-save-alert-outline',
      actions: [{ key: 'stay', label: 'Keep editing' }, { key: 'leave', label: 'Discard changes', kind: 'danger' }],
    }).then((k) => { if (k === 'leave') { setAllowed(true); repeat(); } });
  });
  return useCallback(() => { setAllowed(true); disablePrevention(); }, [disablePrevention]);
}
