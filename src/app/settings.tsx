import React from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import * as Application from 'expo-application';
import { Card, Screen, Button } from '@/ui/components';
import { Group, IconBadge, ListRow, SectionHeader } from '@/ui/kit';
import { colors, spacing, type } from '@/ui/theme';
import { useSession } from '@/state/session';
import { showDialog } from '@/ui/dialog';
import { useT, LANGUAGES, useLang } from '@/i18n';
import { useDbQuery } from '@/ui/hooks';
import { getRow } from '@/db/rowStore';
import { getNumberingState } from '@/services/numbering';
import { getOpsSettings } from '@/services/opsSettings';
import { localDateIso } from '@/domain/localDate';

export default function Settings() {
  const { email, name, userId, sync, signOut } = useSession();
  const router = useRouter();
  const t = useT();
  const env = useSession((s) => s.env);
  const companyId = useSession((s) => s.companyId);
  const lang = useLang((s) => s.lang);
  const { data: cur } = useDbQuery(async (db) => ({
    company: companyId ? await getRow(db, 'companies', companyId) : null,
    next: env && companyId ? (await getNumberingState(env, companyId, localDateIso()))?.nextNumber ?? null : null,
    ops: await getOpsSettings(db),
  }), [companyId]);
  const unsynced = sync.pending + sync.failed + sync.conflicts;

  const out = () => {
    void showDialog({
      title: 'Sign out?', tone: 'warning', icon: 'logout',
      message: unsynced > 0
        ? `${unsynced} change(s) have NOT been uploaded yet. They stay safely on this phone under this account and upload the next time you sign in with it. Nobody else signing in on this phone can see them.`
        : 'All your data is backed up. Another Google account can sign in on this phone without seeing your records.',
      actions: [{ key: 'out', label: 'Sign out', kind: 'danger' }, { key: 'stay', label: 'Cancel', kind: 'quiet' }],
    }).then(async (k) => { if (k === 'out') { await signOut(); router.replace('/login'); } });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t('Settings') }} />
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <IconBadge icon="account-outline" size={48} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: colors.text }]} numberOfLines={1}>{name ?? t('Your account')}</Text>
          <Text style={[type.caption, { color: colors.muted }]} numberOfLines={1}>{email ?? '—'}</Text>
        </View>
      </Card>
      <Text style={[type.caption, { color: colors.muted, marginTop: spacing.sm }]}>
        Account ID {userId?.slice(0, 8)}…  Each account has its own database on this phone and its own cloud backup.
      </Text>

      <View style={{ marginTop: spacing.lg }}>
        <SectionHeader title={t('Business')} />
        <Group>
          <ListRow icon="domain" title={t('Business profile')} subtitle={(cur?.company?.name as string | undefined) || t('Name, GSTIN, bank details, logo')} onPress={() => router.push('/profile')} />
          <ListRow icon="numeric" title={t('Invoice numbering')} subtitle={cur?.next ? `${t('Next number')}: ${cur.next}` : t('Start number, prefix and series letter')} onPress={() => router.push('/numbering')} />
        </Group>
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <SectionHeader title={t('Preferences')} />
        <Group>
          <ListRow icon="tune-variant" title={t('Preferences')} subtitle={`${LANGUAGES.find((l) => l.value === lang)?.label ?? ''} · ${t('Inventory sync on new invoices')}: ${cur?.ops.linkBilling === false ? t('Off') : t('On')}`} onPress={() => router.push('/preferences')} />
        </Group>
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <SectionHeader title={t('Your data')} />
        <Group>
          <ListRow icon="cloud-sync-outline" title={t('Sync & backup')} subtitle={unsynced > 0 ? `${unsynced} change${unsynced > 1 ? 's' : ''} not uploaded yet` : t('Everything is backed up')} onPress={() => router.push('/sync')} />
        </Group>
      </View>

      <View style={{ marginTop: spacing.xxl }}>
        <Button mode="outlined" icon="logout" textColor={colors.red} style={{ borderColor: colors.red }} contentStyle={{ height: 52 }} onPress={out} accessibilityLabel="Sign out or switch account">Sign out / switch account</Button>
      </View>
      <Text style={[type.caption, { color: colors.subtle, textAlign: 'center', marginTop: spacing.lg }]}>
        Shree Sai Fly Ash Industries · v{Application.nativeApplicationVersion ?? '1.0.0'} ({Application.nativeBuildVersion ?? 'dev'})
      </Text>
    </Screen>
  );
}
