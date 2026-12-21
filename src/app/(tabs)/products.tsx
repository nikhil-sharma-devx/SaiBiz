import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Searchbar, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Money, Row, Fab, Button, useRefreshControl } from '@/ui/components';
import { colors, spacing, typo } from '@/ui/theme';
import { useDbQuery } from '@/ui/hooks';
import { listProducts } from '@/repos/queries';
import { INITIAL_PRODUCTS } from '@/config/defaultCompany';
import { bpToPercent } from '@/domain/money';

export default function Products() {
  const refreshControl = useRefreshControl();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const { data, loading } = useDbQuery((db) => listProducts(db, search), [search]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: spacing.md }}>
        <Searchbar placeholder="Search products" value={search} onChangeText={setSearch} style={{ backgroundColor: colors.card }} />
      </View>
      <FlatList
        refreshControl={refreshControl}
        data={data ?? []}
        keyExtractor={(p) => p.id as string}
        contentContainerStyle={{ padding: spacing.md, paddingTop: 0, paddingBottom: 180, gap: 8 }}
        ListEmptyComponent={loading || search ? undefined : (
          <Card>
            <EmptyState title="Your product catalogue is empty" hint="Add your products once and pick them on every invoice. You set the GST rate yourself; nothing is assumed." />
            <Row style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
              {INITIAL_PRODUCTS.map((p) => (
                <Button key={p.name} mode="outlined" compact onPress={() => router.push(`/product/form?name=${encodeURIComponent(p.name)}&uom=${encodeURIComponent(p.uom)}`)}>{p.name}</Button>
              ))}
            </Row>
          </Card>
        )}
        renderItem={({ item: p }) => (
          <Card onPress={() => router.push(`/product/form?id=${p.id as string}`)} style={{ padding: spacing.md, opacity: p.is_active ? 1 : 0.55 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{p.name as string}</Text>
              <Money paise={p.default_rate_paise as number} bold />
            </Row>
            <Text style={{ color: colors.muted, ...typo.caption }}>HSN {(p.hsn as string) || '—'} · per {p.uom as string}</Text>
            <Row style={{ marginTop: 6, flexWrap: 'wrap' }}>
              <Chip label={p.tax_category === 'taxable' ? `GST ${bpToPercent(p.gst_rate_bp as number)}%` : p.tax_category === 'exempt' ? 'Exempt' : 'Zero rated'} tone="blue" />
              {!p.is_active ? <Chip label="Inactive" tone="gray" /> : null}
              {p.track_inventory ? <Chip label="Stock tracked" tone="gray" /> : null}
            </Row>
          </Card>
        )}
      />
      <Fab label="Product" onPress={() => router.push('/product/form')} tab />
    </View>
  );
}

