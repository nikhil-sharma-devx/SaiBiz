import React from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card, Row, Screen } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useSession } from '@/state/session';

type Item = { title: string; hint: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; href: Href };
const ITEMS: Item[] = [
  { title: 'Purchases', hint: 'Supplier bills, ITC, returns', icon: 'cart-arrow-down', href: '/purchases' },
  { title: 'Suppliers', hint: 'People you buy from', icon: 'truck-outline', href: '/suppliers' },
  { title: 'Payables', hint: 'What you owe suppliers, by due date', icon: 'cash-minus', href: '/payables' },
  { title: 'GST summary', hint: 'Output tax, input tax credit, net position', icon: 'percent-outline', href: '/gst' },
  { title: 'Payments', hint: 'Receivables, payments received, overdue', icon: 'cash-multiple', href: '/payments' },
  { title: 'Customer ledger', hint: 'Statements by customer and period', icon: 'book-account-outline', href: '/ledger' },
  { title: 'Reports', hint: 'Sales, GST, products, customers', icon: 'chart-box-outline', href: '/reports' },
  { title: 'Export Center', hint: 'PDF & Excel, share on WhatsApp', icon: 'export-variant', href: '/export' },
  { title: 'Expenses', hint: 'Record and report business expenses', icon: 'receipt-text-outline', href: '/expenses' },
  { title: 'Inventory', hint: 'Production and stock (optional)', icon: 'warehouse', href: '/inventory' },
  { title: 'Business profile', hint: 'Company, GSTIN, bank, invoice settings', icon: 'domain', href: '/profile' },
  { title: 'Invoice numbering', hint: 'Automatic or manual numbers, prefix, start number', icon: 'numeric', href: '/numbering' },
  { title: 'Sync & backup', hint: 'Cloud status, conflicts, retry', icon: 'cloud-sync-outline', href: '/sync' },
  { title: 'Account & settings', hint: 'Signed-in account, sign out', icon: 'account-cog-outline', href: '/settings' },
];

export default function More() {
  const router = useRouter();
  const email = useSession((s) => s.email);
  return (
    <Screen>
      <Text style={{ color: colors.muted, marginBottom: spacing.md }}>Signed in as {email}</Text>
      <View style={{ gap: 8 }}>
        {ITEMS.map((i) => (
          <Card key={i.title} onPress={() => router.push(i.href)} style={{ padding: spacing.md }}>
            <Row>
              <MaterialCommunityIcons name={i.icon} size={26} color={colors.navy} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 15 }}>{i.title}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{i.hint}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color={colors.muted} />
            </Row>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
