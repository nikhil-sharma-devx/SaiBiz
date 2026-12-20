import React from 'react';
import { StyleSheet } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { IconButton } from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, gradients, shadow } from '@/ui/theme';
import { SyncIndicator } from '@/ui/SyncIndicator';

const icon = (name: keyof typeof MaterialCommunityIcons.glyphMap) => {
  const TabIcon = ({ color, size }: { color: unknown; size: number }) => <MaterialCommunityIcons name={name} color={String(color)} size={size + 2} />;
  TabIcon.displayName = `TabIcon(${name})`;
  return TabIcon;
};

const HeaderBg = () => <LinearGradient colors={gradients.header} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />;

export default function TabsLayout() {
  const router = useRouter();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.navyDark }, headerBackground: HeaderBg, headerTintColor: '#fff', headerTitleStyle: { fontWeight: '800' },
        headerRight: () => (
          <>
            <SyncIndicator />
            <IconButton icon="magnify" iconColor="#fff" onPress={() => router.push('/search')} accessibilityLabel="Search" />
          </>
        ),
        tabBarActiveTintColor: colors.accentDark, tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { position: 'absolute', left: 14, right: 14, bottom: 14, height: 66, paddingBottom: 8, paddingTop: 8, borderRadius: 24, borderTopWidth: 0, backgroundColor: '#fff', ...shadow },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('view-dashboard-outline') }} />
      <Tabs.Screen name="invoices" options={{ title: 'Invoices', tabBarIcon: icon('file-document-outline') }} />
      <Tabs.Screen name="customers" options={{ title: 'Customers', tabBarIcon: icon('account-group-outline') }} />
      <Tabs.Screen name="products" options={{ title: 'Products', tabBarIcon: icon('cube-outline') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('dots-grid') }} />
    </Tabs>
  );
}
