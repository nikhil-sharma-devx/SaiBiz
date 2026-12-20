import React from 'react';
import { Tabs, useRouter } from 'expo-router';
import { IconButton } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '@/ui/theme';
import { SyncIndicator } from '@/ui/SyncIndicator';

const icon = (name: keyof typeof MaterialCommunityIcons.glyphMap) => {
  const TabIcon = ({ color, size }: { color: unknown; size: number }) => <MaterialCommunityIcons name={name} color={String(color)} size={size} />;
  TabIcon.displayName = `TabIcon(${name})`;
  return TabIcon;
};

export default function TabsLayout() {
  const router = useRouter();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.navy }, headerTintColor: '#fff',
        headerRight: () => (
          <>
            <SyncIndicator />
            <IconButton icon="magnify" iconColor="#fff" onPress={() => router.push('/search')} accessibilityLabel="Search everything" />
          </>
        ),
        tabBarActiveTintColor: colors.navy, tabBarStyle: { height: 64, paddingBottom: 8, paddingTop: 6 }, tabBarLabelStyle: { fontSize: 12 },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Dashboard', tabBarIcon: icon('view-dashboard-outline') }} />
      <Tabs.Screen name="invoices" options={{ title: 'Invoices', tabBarIcon: icon('file-document-outline') }} />
      <Tabs.Screen name="customers" options={{ title: 'Customers', tabBarIcon: icon('account-group-outline') }} />
      <Tabs.Screen name="products" options={{ title: 'Products', tabBarIcon: icon('cube-outline') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('dots-grid') }} />
    </Tabs>
  );
}

