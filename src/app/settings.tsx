import React from 'react';
import { Alert } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import * as Application from 'expo-application';
import { KeyValue, Card, Screen, SectionCard } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useSession } from '@/state/session';

export default function Settings() {
  const { email, name, userId, sync, signOut } = useSession();
  const router = useRouter();

  const out = () => {
    const unsynced = sync.pending + sync.failed + sync.conflicts;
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
      <SectionCard title="Signed in with Google">
        <KeyValue k="Name" v={name ?? '—'} />
        <KeyValue k="Email" v={email ?? '—'} />
        <Text style={{ color: colors.muted, fontSize: 12 }}>Account ID {userId?.slice(0, 8)}…  Each account has its own database on this phone and its own cloud backup.</Text>
        <Button mode="outlined" icon="swap-horizontal" onPress={out}>Switch account / sign out</Button>
      </SectionCard>
      <SectionCard title="Invoice configuration">
        <Button mode="outlined" icon="numeric" onPress={() => router.push('/numbering')}>Invoice numbering</Button>
        <Text style={{ color: colors.muted, fontSize: 12 }}>Automatic or manual numbers, starting number, optional prefix and yearly restart.</Text>
      </SectionCard>
      <SectionCard title="Labour, production & inventory">
        <Button mode="outlined" icon="cog-outline" onPress={() => router.push('/labour/settings')}>Labour & inventory settings</Button>
        <Text style={{ color: colors.muted, fontSize: 12 }}>Default rate and unit, hourly and shift tracking, linking billing and production with stock, negative stock and low-stock alerts.</Text>
      </SectionCard>
      <Card style={{ marginBottom: spacing.md }}>
        <Text style={{ color: colors.muted }}>Version {Application.nativeApplicationVersion ?? '1.0.0'} ({Application.nativeBuildVersion ?? 'dev'})</Text>
      </Card>
    </Screen>
  );
}
