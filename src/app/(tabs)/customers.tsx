import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import {Searchbar, Text } from 'react-native-paper';
import { Card, EmptyState, Money, Row, Fab, useRefreshControl } from '@/ui/components';
import { colors, spacing, typo } from '@/ui/theme';
import { useDbQuery } from '@/ui/hooks';
import { listCustomers } from '@/repos/queries';

export default function Customers() {
  const refreshControl = useRefreshControl();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const { data, loading } = useDbQuery((db) => listCustomers(db, search), [search]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: spacing.md }}>
        <Searchbar placeholder="Search name, phone or GSTIN" value={search} onChangeText={setSearch} style={{ backgroundColor: colors.card }} />
      </View>
      <FlatList
        refreshControl={refreshControl}
        data={data ?? []}
        keyExtractor={(c) => c.id as string}
        contentContainerStyle={{ padding: spacing.md, paddingTop: 0, paddingBottom: 180, gap: 8 }}
        ListEmptyComponent={loading ? undefined : <EmptyState title={search ? 'No matching customers' : 'No customers yet'} hint="Add a customer here, or while creating an invoice." action={search ? undefined : 'Add customer'} onAction={() => router.push('/customer/form')} />}
        renderItem={({ item: c }) => (
          <Card onPress={() => router.push(`/customer/${c.id}`)} style={{ padding: spacing.md }}>
            <Text numberOfLines={2} style={{ ...typo.body, fontWeight: '700' }}>{c.name as string}</Text>
            <Text numberOfLines={1} style={{ color: colors.muted, ...typo.caption }}>{[c.phone, c.id_number].filter(Boolean).join(' · ') || 'No contact details'}</Text>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 6, gap: spacing.md }}>
              <Text style={{ color: colors.muted, flex: 1, flexShrink: 1 }}>{c.invoice_count} invoice{c.invoice_count === 1 ? '' : 's'} · Billed <Text style={{ color: colors.text }}>₹{(c.billed_paise / 100).toLocaleString('en-IN')}</Text></Text>
              {c.outstanding_paise > 0 ? <Money paise={c.outstanding_paise} bold color={colors.orange} /> : <Text style={{ color: colors.green }}>Settled</Text>}
            </Row>
          </Card>
        )}
      />
      <Fab label="Customer" onPress={() => router.push('/customer/form')} tab />
    </View>
  );
}

