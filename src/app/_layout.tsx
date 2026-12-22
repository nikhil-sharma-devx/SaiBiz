import React, { useEffect } from 'react';
import { View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, PaperProvider, Text } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { envProblems } from '@/config/env';
import { useSession } from '@/state/session';
import { colors, headerOptions, theme } from '@/ui/theme';
import { ToastHost } from '@/ui/toast';
import { DialogHost } from '@/ui/dialog';
import { ReminderSync } from '@/ui/ReminderSync';
import { LanguageSync } from '@/ui/LanguageSync';

export default function RootLayout() {
  const status = useSession((s) => s.status);
  const init = useSession((s) => s.init);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => { init(); }, [init]);

  useEffect(() => {
    const inLogin = segments[0] === 'login';
    if (status === 'signedOut' && !inLogin) router.replace('/login');
    if (status === 'ready' && inLogin) router.replace('/');
  }, [status, segments, router]);

  let gate: React.ReactNode = null;
  if (status === 'misconfigured') {
    gate = (
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', backgroundColor: colors.bg }}>
        <Text variant="headlineSmall" style={{ color: colors.text, marginBottom: 8 }}>Setup needed</Text>
        <Text>Create a <Text style={{ fontWeight: '700' }}>.env</Text> file (see .env.example) with your Supabase URL and anon key, then restart the app.</Text>
        {envProblems.map((p) => <Text key={p} style={{ color: colors.red, marginTop: 6 }}>{p}</Text>)}
      </View>
    );
  } else if (status === 'booting') {
    gate = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}><ActivityIndicator color={colors.accent} /></View>;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PaperProvider theme={theme}>
          <StatusBar style="dark" />
          {gate ?? (
            <Stack screenOptions={{ ...headerOptions, animation: 'fade_from_bottom', animationDuration: 220, contentStyle: { backgroundColor: colors.bg } }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="login" options={{ headerShown: false }} />
            </Stack>
          )}
          <ReminderSync />
          <LanguageSync />
          <ToastHost />
          <DialogHost />
        </PaperProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
