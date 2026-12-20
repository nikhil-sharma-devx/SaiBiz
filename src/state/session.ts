import { create } from 'zustand';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { env as appEnv } from '@/config/env';
import { INITIAL_COMPANY } from '@/config/defaultCompany';
import { DbLock, createExpoDb, openUserDatabase } from '@/db/expoDb';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import type { Db } from '@/db/types';
import { SyncEngine, getSyncStatus } from '@/sync/engine';
import { createSupabaseRemote } from '@/sync/supabaseRemote';
import { signInWithGoogle, signOutGoogle } from '@/auth/google';
import type { SQLiteDatabase } from 'expo-sqlite';

type Status = 'booting' | 'misconfigured' | 'signedOut' | 'ready';

interface SyncInfo {
  online: boolean;
  running: boolean;
  pending: number;
  failed: number;
  conflicts: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

interface SessionState {
  status: Status;
  userId: string | null;
  email: string | null;
  name: string | null;
  companyId: string | null;
  env: StoreEnv | null;
  /** Bumped after every local write / sync so screens re-query SQLite. */
  dataVersion: number;
  sync: SyncInfo;
  init(): void;
  signIn(): Promise<{ ok: boolean; message?: string }>;
  signOut(): Promise<void>;
  syncNow(): Promise<void>;
  afterWrite(): void;
  refreshSyncInfo(): Promise<void>;
  retryFailed(): Promise<void>;
}

let initialised = false;
let engine: SyncEngine | null = null;
let rawDb: SQLiteDatabase | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;
let activeUser: string | null = null;

const emptySync: SyncInfo = { online: true, running: false, pending: 0, failed: 0, conflicts: 0, lastSyncedAt: null, lastError: null };

export const useSession = create<SessionState>((set, get) => {
  const openFor = async (session: Session) => {
    const user = session.user;
    if (activeUser === user.id && get().env) return;
    await closeDb(); // never keep a previous account's database open
    const raw = await openUserDatabase(user.id);
    rawDb = raw;
    const lock = new DbLock();
    const uiDb: Db = createExpoDb(raw, lock);
    const syncDb: Db = createExpoDb(raw, lock);
    await runMigrations(uiDb);
    const base = { clock: { now: () => new Date().toISOString() }, uuid: () => Crypto.randomUUID(), userId: user.id };
    const env: StoreEnv = { ...base, db: uiDb };
    const syncEnv: StoreEnv = { ...base, db: syncDb };
    engine = supabase ? new SyncEngine({ env: syncEnv, remote: createSupabaseRemote(supabase) }) : null;
    activeUser = user.id;

    // First sign-in on this device: restore from the cloud BEFORE seeding anything.
    set({ status: 'ready', userId: user.id, email: user.email ?? null, name: (user.user_metadata?.full_name as string) ?? null, env, companyId: null });
    const online = (await NetInfo.fetch()).isConnected !== false;
    const hasCompany = async () => (await uiDb.first<{ id: string }>(`SELECT id FROM companies WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1`))?.id ?? null;
    let companyId = await hasCompany();
    if (!companyId && online && engine) {
      try { await engine.run(); } catch { /* offline restore is best-effort */ }
      companyId = await hasCompany();
    }
    if (!companyId) {
      const c = await saveRow(env, 'companies', { ...INITIAL_COMPANY, owner_name: user.user_metadata?.full_name ?? null });
      companyId = c.id as string;
    }
    set({ companyId });
    await get().refreshSyncInfo();
    void get().syncNow();
  };

  const closeDb = async () => {
    if (debounce) clearTimeout(debounce);
    engine = null;
    activeUser = null;
    const r = rawDb;
    rawDb = null;
    if (r) await r.closeAsync().catch(() => undefined);
  };

  return {
    status: appEnv ? 'booting' : 'misconfigured',
    userId: null, email: null, name: null, companyId: null, env: null, dataVersion: 0, sync: emptySync,

    init() {
      if (initialised || !supabase) return;
      initialised = true;
      supabase.auth.getSession().then(async ({ data }) => {
        if (data.session) await openFor(data.session);
        else set({ status: 'signedOut' });
      });
      supabase.auth.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_OUT') {
          await closeDb();
          set({ status: 'signedOut', userId: null, email: null, name: null, env: null, companyId: null, sync: emptySync });
        } else if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
          if (activeUser !== session.user.id) await openFor(session);
        }
      });
      NetInfo.addEventListener((s) => {
        const online = s.isConnected !== false && s.isInternetReachable !== false;
        const was = get().sync.online;
        set({ sync: { ...get().sync, online } });
        if (online && !was) void get().syncNow();
      });
      AppState.addEventListener('change', (st) => { if (st === 'active') void get().syncNow(); });
    },

    async signIn() {
      const r = await signInWithGoogle();
      return r.ok ? { ok: true } : { ok: false, message: r.cancelled ? undefined : r.message };
    },

    async signOut() {
      await supabase?.auth.signOut();
      await signOutGoogle();
      await closeDb();
      set({ status: 'signedOut', userId: null, email: null, name: null, env: null, companyId: null, sync: emptySync });
    },

    async syncNow() {
      const { env, sync } = get();
      if (!engine || !env || sync.running || !sync.online) return;
      set({ sync: { ...get().sync, running: true } });
      try {
        const r = await engine.run();
        if (r.pulled > 0 || r.pushed > 0) set({ dataVersion: get().dataVersion + 1 });
        set({ sync: { ...get().sync, lastError: null } });
      } catch (e) {
        set({ sync: { ...get().sync, lastError: (e as Error).message } });
      } finally {
        set({ sync: { ...get().sync, running: false } });
        await get().refreshSyncInfo();
      }
    },

    afterWrite() {
      set({ dataVersion: get().dataVersion + 1 });
      void get().refreshSyncInfo();
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void get().syncNow(), 2500);
    },

    async refreshSyncInfo() {
      const env = get().env;
      if (!env) return;
      const s = await getSyncStatus(env.db);
      set({ sync: { ...get().sync, pending: s.pending, failed: s.failed, conflicts: s.conflicts, lastSyncedAt: s.lastSyncedAt } });
    },

    async retryFailed() {
      await engine?.retryFailed();
      await get().syncNow();
    },
  };
});

export const getEngine = () => engine;
