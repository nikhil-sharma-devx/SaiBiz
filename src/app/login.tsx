import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSession } from '@/state/session';
import { colors } from '@/ui/theme';

export default function Login() {
  const signIn = useSession((s) => s.signIn);
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      const r = await signIn();
      if (!r.ok && r.message) Alert.alert('Sign-in failed', r.message);
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy }}>
      <View style={{ flex: 1, padding: 28, justifyContent: 'center', gap: 14 }}>
        <Text variant="displaySmall" style={{ color: '#fff', fontWeight: '700' }}>Shree Sai{'\n'}Fly Ash Industries</Text>
        <Text style={{ color: '#c9d4f0', fontSize: 16 }}>Billing & invoice management. Works offline; your data is backed up to your own Google-linked account.</Text>
        <Button mode="contained" icon="google" onPress={go} loading={busy} disabled={busy} buttonColor="#fff" textColor={colors.navy}
          contentStyle={{ height: 54 }} labelStyle={{ fontSize: 16, fontWeight: '700' }} style={{ marginTop: 24 }}>
          Continue with Google
        </Button>
        <Text style={{ color: '#9fb0d8', fontSize: 12, textAlign: 'center' }}>You will choose a Google account. Each account has its own private invoices, customers and settings.</Text>
      </View>
    </SafeAreaView>
  );
}
