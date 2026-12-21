import React from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card, Reveal, Screen } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useSession } from '@/state/session';

type Item = { title: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; href: Href };
const ITEMS: Item[] = [
  { title: 'Purchases', icon: 'cart-arrow-down', href: '/purchases' },
  { title: 'Suppliers', icon: 'truck-outline', href: '/suppliers' },
  { title: 'Payables', icon: 'cash-minus', href: '/payables' },
  { title: 'GST summary', icon: 'percent-outline', href: '/gst' },
  { title: 'Payments', icon: 'cash-multiple', href: '/payments' },
  { title: 'Customer ledger', icon: 'book-account-outline', href: '/ledger' },
  { title: 'Reports', icon: 'chart-box-outline', href: '/reports' },
  { title: 'Export Center', icon: 'export-variant', href: '/export' },
  { title: 'Expenses', icon: 'receipt-text-outline', href: '/expenses' },
  { title: 'Inventory', icon: 'warehouse', href: '/inventory' },
  { title: 'Labour & production', icon: 'account-hard-hat', href: '/labour' },
  { title: 'Business profile', icon: 'domain', href: '/profile' },
  { title: 'Invoice numbering', icon: 'numeric', href: '/numbering' },
  { title: 'Sync & backup', icon: 'cloud-sync-outline', href: '/sync' },
  { title: 'Account & settings', icon: 'account-cog-outline', href: '/settings' },
];

export default function More() {
  const router = useRouter();
  const email = useSession((s) => s.email);
  return (
    <Screen tab>
      <Text style={{ color: colors.muted, marginBottom: spacing.md }} numberOfLines={1}>{email}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {ITEMS.map((i, n) => (
          <Reveal key={i.title} index={Math.floor(n / 2)} style={{ flexBasis: '47%', flexGrow: 1 }}>
            <Card onPress={() => router.push(i.href)} style={{ padding: spacing.md, gap: 10, minHeight: 104 }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: colors.blueBg, alignItems: 'center', justifyContent: 'center' }}>
                <MaterialCommunityIcons name={i.icon} size={23} color={colors.accentDark} />
              </View>
              <Text style={{ fontWeight: '800', fontSize: 14 }} numberOfLines={2}>{i.title}</Text>
            </Card>
          </Reveal>
        ))}
      </View>
    </Screen>
  );
}
