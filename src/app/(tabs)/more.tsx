import React from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Text } from 'react-native-paper';
import * as Application from 'expo-application';
import { Card, Screen } from '@/ui/components';
import { Group, IconBadge, ListRow, SectionHeader } from '@/ui/kit';
import { colors, spacing, type } from '@/ui/theme';
import { useSession } from '@/state/session';

type Icon = React.ComponentProps<typeof ListRow>['icon'];
type Item = { title: string; subtitle: string; icon: Icon; href: Href };
type Section = { title: string; items: Item[] };

/** Grouped by intent, most used first. */
const SECTIONS: Section[] = [
  { title: 'Money', items: [
    { title: 'Payments', subtitle: 'Money received from customers', icon: 'cash-multiple', href: '/payments' },
    { title: 'Customer ledger', subtitle: 'Balance and history per customer', icon: 'book-account-outline', href: '/ledger' },
    { title: 'Purchases', subtitle: 'Supplier bills you have entered', icon: 'cart-arrow-down', href: '/purchases' },
    { title: 'Money to pay', subtitle: 'Everything due: bills, transport, wages', icon: 'clipboard-list-outline', href: '/money-to-pay' },
    { title: 'Payables', subtitle: 'What you owe suppliers', icon: 'cash-minus', href: '/payables' },
    { title: 'Suppliers', subtitle: 'Your supplier list', icon: 'truck-outline', href: '/suppliers' },
    { title: 'Expenses', subtitle: 'Day-to-day business costs', icon: 'receipt-text-outline', href: '/expenses' },
  ] },
  { title: 'Operations', items: [
    { title: 'Inventory', subtitle: 'Day-wise stock of bricks and materials', icon: 'warehouse', href: '/inventory' },
    { title: 'Brick costing', subtitle: 'What one brick costs and what you earn', icon: 'calculator-variant-outline', href: '/costing' },
    { title: 'Maintenance', subtitle: 'Repairs, spares and engineer visits', icon: 'wrench-outline', href: '/maintenance' },
    { title: 'Electricity & bills', subtitle: 'Bills, due dates and daily burn', icon: 'flash-outline', href: '/bills' },
    { title: 'Transport', subtitle: 'Vehicles, trips and freight payments', icon: 'truck-delivery-outline', href: '/transport' },
    { title: 'Labour & production', subtitle: 'Crews, daily work and wages', icon: 'account-hard-hat', href: '/labour' },
  ] },
  { title: 'Reports & data', items: [
    { title: 'GST summary', subtitle: 'Tax collected, paid and payable', icon: 'percent-outline', href: '/gst' },
    { title: 'GSTR-1 export', subtitle: 'Monthly sales return file for your accountant', icon: 'file-export-outline', href: '/gstr1' },
    { title: 'Reports', subtitle: 'Sales and purchase reports', icon: 'chart-box-outline', href: '/reports' },
    { title: 'Export Center', subtitle: 'PDF and Excel, share on WhatsApp', icon: 'export-variant', href: '/export' },
  ] },
  { title: 'Business', items: [
    { title: 'Business profile', subtitle: 'Name, GSTIN, bank details, logo', icon: 'domain', href: '/profile' },
    { title: 'Invoice numbering', subtitle: 'Prefix, starting number, yearly restart', icon: 'numeric', href: '/numbering' },
  ] },
  { title: 'Account', items: [
    { title: 'Sync & backup', subtitle: 'Cloud backup status and conflicts', icon: 'cloud-sync-outline', href: '/sync' },
    { title: 'Account & settings', subtitle: 'Signed-in account, sign out', icon: 'account-cog-outline', href: '/settings' },
  ] },
];

export default function More() {
  const router = useRouter();
  const email = useSession((s) => s.email);
  const name = useSession((s) => s.name);
  return (
    <Screen tab>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <IconBadge icon="account-outline" size={48} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: colors.text }]} numberOfLines={1}>{name ?? 'Your account'}</Text>
          {email ? <Text style={[type.caption, { color: colors.muted }]} numberOfLines={1}>{email}</Text> : null}
        </View>
      </Card>
      {SECTIONS.map((sec) => (
        <View key={sec.title} style={{ marginTop: spacing.lg }}>
          <SectionHeader title={sec.title} />
          <Group>
            {sec.items.map((i) => <ListRow key={i.title} icon={i.icon} title={i.title} subtitle={i.subtitle} onPress={() => router.push(i.href)} />)}
          </Group>
        </View>
      ))}
      <Text style={[type.caption, { color: colors.subtle, textAlign: 'center', marginTop: spacing.xxl }]}>
        Shree Sai Fly Ash Industries · v{Application.nativeApplicationVersion ?? '1.0.0'}
      </Text>
    </Screen>
  );
}
