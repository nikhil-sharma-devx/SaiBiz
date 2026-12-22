import React, { useState } from 'react';
import { View } from 'react-native';
import { showDialog } from '@/ui/dialog';
import { Stack, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { checkCloudSchema, type CloudSchemaProblem } from '@/sync/supabaseRemote';
import { Text } from 'react-native-paper';
import { Card, Chip, KeyValue, Loading, Row, Screen, SectionCard, Button } from '@/ui/components';
import { colors, spacing, typo } from '@/ui/theme';
import { useDbQuery } from '@/ui/hooks';
import { getEngine, useSession } from '@/state/session';
import type { Row as DbRow } from '@/db/types';
import { toastError } from '@/ui/toast';

const REASONS: Record<string, string> = {
  duplicate_invoice_number: 'Another device already used this invoice number.',
  modified_on_another_device: 'This record was changed on another device and on this one.',
  id_exists_with_different_data: 'A record with this ID already exists in the cloud with different data.',
  issued_invoice_is_immutable: 'The cloud refused a change to an issued invoice.',
};

export default function SyncScreen() {
  const router = useRouter();
  const [cloud, setCloud] = useState<{ checked: number; problems: CloudSchemaProblem[] } | null>(null);
  const [checking, setChecking] = useState(false);
  const runCheck = async () => {
    if (!supabase) return;
    setChecking(true);
    try { setCloud(await checkCloudSchema(supabase)); } catch (e) { toastError('Could not check', (e as Error).message); } finally { setChecking(false); }
  };
  const sync = useSession((s) => s.sync);
  const syncNow = useSession((s) => s.syncNow);
  const retry = useSession((s) => s.retryFailed);
  const afterWrite = useSession((s) => s.afterWrite);
  const { data } = useDbQuery(async (db) => ({
    conflicts: await db.all<DbRow>(`SELECT * FROM sync_conflicts WHERE resolved_at IS NULL ORDER BY created_at DESC`),
    queue: await db.all<DbRow>(`SELECT table_name, row_id, status, attempts, last_error, next_attempt_at FROM sync_queue ORDER BY created_at LIMIT 50`),
    errors: await db.all<DbRow>(`SELECT table_name, message, created_at FROM sync_errors ORDER BY created_at DESC LIMIT 15`),
  }), [sync.pending, sync.conflicts, sync.failed]);

  const resolve = (id: string, choice: 'keep_server' | 'keep_local' | 'discard_local') => {
    const msg = choice === 'keep_server' ? 'Your changes on this phone to this record will be discarded and the cloud version kept.' : choice === 'discard_local' ? 'This record will be removed from this phone and will not be uploaded. The cloud has no copy of it.' : 'Your version will replace the cloud version.';
    void showDialog({
      title: choice === 'keep_server' ? 'Keep the cloud version?' : choice === 'discard_local' ? 'Discard this record?' : 'Keep my version?', message: msg,
      tone: choice === 'keep_local' ? 'info' : 'warning', icon: choice === 'discard_local' ? 'delete-outline' : 'cloud-sync-outline',
      actions: [{ key: 'go', label: choice === 'keep_server' ? 'Keep cloud version' : choice === 'discard_local' ? 'Discard record' : 'Keep my version', kind: choice === 'keep_local' ? 'primary' : 'danger' }, { key: 'no', label: 'Cancel', kind: 'quiet' }],
    }).then(async (k) => {
      if (k !== 'go') return;
      try { await getEngine()?.resolveConflict(id, choice); afterWrite(); } catch (e) { toastError('Cannot resolve', (e as Error).message); }
    });
  };

  if (!data) return <Screen><Loading /></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Sync & backup' }} />
      <Card style={{ marginBottom: spacing.md }}>
        <Row style={{ justifyContent: 'space-between' }}><Text variant="titleMedium">Status</Text><Chip label={sync.online ? 'Online' : 'Offline'} tone={sync.online ? 'green' : 'gray'} /></Row>
        <KeyValue k="Waiting to upload" v={String(sync.pending)} />
        <KeyValue k="Failed (will retry)" v={String(sync.failed)} />
        <KeyValue k="Conflicts" v={String(sync.conflicts)} />
        <KeyValue k="Last synced" v={sync.lastSyncedAt ? new Date(sync.lastSyncedAt).toLocaleString() : 'Never'} />
        {sync.lastError ? <Text style={{ color: colors.red }}>{sync.lastError}</Text> : null}
        <Row style={{ marginTop: 8 }}>
          <Button mode="contained" icon="sync" loading={sync.running} disabled={!sync.online || sync.running} onPress={() => void syncNow()} style={{ flex: 1 }}>Sync now</Button>
          {sync.failed > 0 ? <Button mode="outlined" onPress={() => void retry()}>Retry failed</Button> : null}
        </Row>
        {!sync.online ? <Text style={{ color: colors.muted, marginTop: 6 }}>You are offline. Billing works normally; changes upload automatically once you are back online.</Text> : null}
      </Card>

      <SectionCard title={`Conflicts (${data.conflicts.length})`}>
        {data.conflicts.length === 0 ? <Text style={{ color: colors.muted }}>No conflicts.</Text> : data.conflicts.map((c) => {
          let local: Record<string, unknown> = {};
          try { local = JSON.parse(c.local_json as string) as Record<string, unknown>; } catch { /* a damaged copy still shows its table and id */ }
          const label = String(local.invoice_number ?? local.name ?? local.key ?? c.row_id);
          return (
            <View key={c.id as string} style={{ gap: 4, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 8 }}>
              <Text style={{ fontWeight: '700' }}>{String(c.table_name).replace(/_/g, ' ')}: {label}</Text>
              <Text style={{ color: colors.muted }}>{REASONS[c.reason as string] ?? String(c.reason)}</Text>
              {c.server_json ? <Row>
                <Button compact mode="outlined" onPress={() => resolve(c.id as string, 'keep_server')}>Keep cloud version</Button>
                <Button compact mode="outlined" onPress={() => resolve(c.id as string, 'keep_local')}>Keep mine</Button>
              </Row> : String(c.table_name) === 'invoices' ? (
                <Button compact mode="outlined" onPress={() => router.push(`/invoice/${String(c.row_id)}`)}>Open invoice to renumber</Button>
              ) : (
                <Button compact mode="outlined" textColor={colors.red} onPress={() => resolve(c.id as string, 'discard_local')}>Discard my change</Button>
              )}
            </View>
          );
        })}
        <Text style={{ color: colors.muted, ...typo.caption }}>Nothing is ever overwritten silently. Issued invoices can never be replaced by an edited copy.</Text>
      </SectionCard>

      <SectionCard title="Cloud setup check">
        <Text style={{ color: colors.muted, ...typo.caption }}>Checks that every table and column this app syncs exists in the cloud database. Run it after an update, or when records stay in the failed list.</Text>
        <Button mode="outlined" icon="cloud-check-outline" loading={checking} disabled={checking || !supabase} onPress={() => void runCheck()}>Check cloud setup</Button>
        {cloud ? (cloud.problems.length === 0
          ? <Text style={{ color: colors.green, fontWeight: '600' }}>All {cloud.checked} tables are set up correctly.</Text>
          : <View style={{ gap: 4 }}>
              <Text style={{ color: colors.red, fontWeight: '700' }}>{cloud.problems.length} of {cloud.checked} tables need attention. Ask whoever manages the cloud database to apply the latest migrations, then check again.</Text>
              {cloud.problems.map((p) => <Text key={p.table} style={{ ...typo.caption }}>{p.table.replace(/_/g, ' ')}: {p.message}</Text>)}
            </View>) : null}
      </SectionCard>

      <SectionCard title="Upload queue" collapsible initiallyOpen={false}>
        {data.queue.length === 0 ? <Text style={{ color: colors.muted }}>Empty: everything is uploaded.</Text> : data.queue.map((q, n) => (
          <Text key={n} style={{ ...typo.caption }}>{String(q.table_name)} · {String(q.status)} · tries {String(q.attempts)}{q.last_error ? ` · ${String(q.last_error)}` : ''}</Text>
        ))}
      </SectionCard>
      <SectionCard title="Recent sync errors" collapsible initiallyOpen={false}>
        {data.errors.length === 0 ? <Text style={{ color: colors.muted }}>None.</Text> : data.errors.map((e, n) => <Text key={n} style={{ ...typo.caption }}>{String(e.created_at).slice(0, 16).replace('T', ' ')} · {String(e.message)}</Text>)}
      </SectionCard>
    </Screen>
  );
}
