import React from 'react';
import { Tabs, useRouter } from 'expo-router';
import { IconButton } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, headerOptions, raised, typo } from '@/ui/theme';
import { SyncIndicator } from '@/ui/SyncIndicator';
import { useT } from '@/i18n';

const icon = (name: keyof typeof MaterialCommunityIcons.glyphMap) => {
  const TabIcon = ({ color, size }: { color: unknown; size: number }) => <MaterialCommunityIcons name={name} color={String(color)} size={size + 2} />;
  TabIcon.displayName = `TabIcon(${name})`;
  return TabIcon;
};

export default function TabsLayout() {
  const router = useRouter();
  const t = useT();
  return (
    <Tabs
      screenOptions={{
        ...headerOptions,
        headerRight: () => (
          <>
            <SyncIndicator />
            <IconButton icon="magnify" iconColor={colors.text} onPress={() => router.push('/search')} accessibilityLabel="Search" />
          </>
        ),
        tabBarActiveTintColor: colors.accentDark, tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { position: 'absolute', left: 14, right: 14, bottom: 14, height: 66, paddingBottom: 8, paddingTop: 8, borderRadius: 22, borderTopWidth: 0, backgroundColor: colors.card, ...raised },
        tabBarLabelStyle: { ...typo.caption, fontWeight: '600' },
      }}>
      <Tabs.Screen name="index" options={{ title: t('Home'), tabBarIcon: icon('view-dashboard-outline') }} />
      <Tabs.Screen name="invoices" options={{ title: t('Invoices'), tabBarIcon: icon('file-document-outline') }} />
      <Tabs.Screen name="customers" options={{ title: t('Customers'), tabBarIcon: icon('account-group-outline') }} />
      <Tabs.Screen name="products" options={{ title: t('Products'), tabBarIcon: icon('cube-outline') }} />
      <Tabs.Screen name="more" options={{ title: t('More'), tabBarIcon: icon('dots-grid') }} />
    </Tabs>
  );
}
