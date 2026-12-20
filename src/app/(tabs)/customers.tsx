import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FAB, Searchbar, Text } from 'react-native-paper';
import { Card, EmptyState, Money, Row } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useDbQuery } from '@/ui/hooks';
import { listCustomers } from '@/repos/queries';

export default function Customers() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const { data, loading } = useDbQuery((db) => listCustomers(db, search), [search]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: spacing.md }}>
        <Searchbar placeholder="Search name, phone or GSTIN" value={search} onChangeText={setSearch} style={{ backgroundColor: colors.card }} />
      </View>
      <FlatList
        data={data ?? []}
        keyExtractor={(c) => c.id as string}
        contentContainerStyle={{ padding: spacing.md, paddingTop: 0, paddingBottom: 100, gap: 8 }}
        ListEmptyComponent={loading ? undefined : <EmptyState title={search ? 'No matching customers' : 'No customers yet'} hint="Add a customer here, or while creating an invoice." action={search ? undefined : 'Add customer'} onAction={() => router.push('/customer/form')} />}
        renderItem={({ item: c }) => (
          <Card onPress={() => router.push(`/customer/${c.id}`)} style={{ padding: spacing.md }}>
            <Text style={{ fontWeight: '700', fontSize: 15 }}>{c.name as string}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{[c.phone, c.id_number].filter(Boolean).join(' · ') || 'No contact details'}</Text>
            <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
              <Text style={{ color: colors.muted }}>{c.invoice_count} invoice{c.invoice_count === 1 ? '' : 's'} · Billed <Text style={{ color: colors.text }}>₹{(c.billed_paise / 100).toLocaleString('en-IN')}</Text></Text>
              {c.outstanding_paise > 0 ? <Money paise={c.outstanding_paise} bold color={colors.orange} /> : <Text style={{ color: colors.green }}>Settled</Text>}
            </Row>
          </Card>
        )}
      />
      <FAB icon="plus" label="Customer" onPress={() => router.push('/customer/form')} style={{ position: 'absolute', right: 16, bottom: 16, backgroundColor: colors.navy }} color="#fff" />
    </View>
  );
}

