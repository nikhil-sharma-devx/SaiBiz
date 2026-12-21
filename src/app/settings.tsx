import React from 'react';
import { Alert, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import * as Application from 'expo-application';
import { Card, Screen, Button } from '@/ui/components';
import { Group, IconBadge, ListRow, SectionHeader } from '@/ui/kit';
import { colors, spacing, type } from '@/ui/theme';
import { useSession } from '@/state/session';

export default function Settings() {
  const { email, name, userId, sync, signOut } = useSession();
  const router = useRouter();
  const unsynced = sync.pending + sync.failed + sync.conflicts;

  const out = () => {
    Alert.alert(
      'Sign out?',
      unsynced > 0
        ? `${unsynced} change(s) have NOT been uploaded yet. They stay safely on this phone under this account and upload the next time you sign in with it. Nobody else signing in on this phone can see them.`
        : 'All your data is backed up. Another Google account can sign in on this phone without seeing your records.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: async () => { await signOut(); router.replace('/login'); } }],
    );
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Account & settings' }} />
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <IconBadge icon="account-outline" size={48} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: colors.text }]} numberOfLines={1}>{name ?? 'Your account'}</Text>
          <Text style={[type.caption, { color: colors.muted }]} numberOfLines={1}>{email ?? '—'}</Text>
        </View>
      </Card>
      <Text style={[type.caption, { color: colors.muted, marginTop: spacing.sm }]}>
        Account ID {userId?.slice(0, 8)}…  Each account has its own database on this phone and its own cloud backup.
      </Text>

      <View style={{ marginTop: spacing.lg }}>
        <SectionHeader title="Business" />
        <Group>
          <ListRow icon="domain" title="Business profile" subtitle="Name, GSTIN, bank details, logo" onPress={() => router.push('/profile')} />
          <ListRow icon="numeric" title="Invoice numbering" subtitle="Automatic or manual numbers, prefix and yearly restart" onPress={() => router.push('/numbering')} />
          <ListRow icon="cog-outline" title="Labour & inventory settings" subtitle="Default rate and unit, stock rules and low-stock alerts" onPress={() => router.push('/labour/settings')} />
        </Group>
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <SectionHeader title="Your data" />
        <Group>
          <ListRow icon="cloud-sync-outline" title="Sync & backup" subtitle={unsynced > 0 ? `${unsynced} change${unsynced > 1 ? 's' : ''} not uploaded yet` : 'Everything is backed up'} onPress={() => router.push('/sync')} />
          <ListRow icon="export-variant" title="Export Center" subtitle="PDF and Excel, share on WhatsApp" onPress={() => router.push('/export')} />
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
