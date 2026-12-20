import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { FAB, Searchbar, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Money, Row, Screen } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useDbQuery } from '@/ui/hooks';
import { supplierBalances } from '@/repos/purchaseQueries';
interface SupplierRow { id: string; name: string; gstin: string | null; phone: string | null; city: string | null; registration_type: string }

export default function Suppliers() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const { data } = useDbQuery(async (db) => {
    const list = await db.all<SupplierRow>(`SELECT id, name, gstin, phone, city, registration_type FROM suppliers WHERE deleted_at IS NULL AND archived = 0 ORDER BY name COLLATE NOCASE`);
    const bal = new Map((await supplierBalances(db, undefined, true)).map((b) => [b.id, b]));
    return list.map((s) => ({ ...s, owed: bal.get(s.id)?.outstandingPaise ?? 0 }));
  }, []);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter((s) => !t || `${s.name} ${s.gstin ?? ''} ${s.phone ?? ''} ${s.city ?? ''}`.toLowerCase().includes(t));
  }, [data, q]);

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Stack.Screen options={{ title: 'Suppliers' }} />
        <Searchbar placeholder="Search name, GSTIN, phone" value={q} onChangeText={setQ} style={{ marginBottom: spacing.md }} />
        {shown.length === 0 ? (
          <EmptyState title={q ? 'No supplier matches' : 'No suppliers yet'} hint="Add the people you buy from, so purchase bills and payments can be tracked." action="Add supplier" onAction={() => router.push('/supplier-edit')} />
        ) : shown.map((s) => (
          <Card key={s.id} onPress={() => router.push({ pathname: '/supplier-edit', params: { id: s.id } })} style={{ marginBottom: 8 }}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700' }}>{s.name}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{[s.gstin, s.city, s.phone].filter(Boolean).join(' · ') || 'No details yet'}</Text>
                <View style={{ flexDirection: 'row', marginTop: 4 }}><Chip label={s.registration_type} tone={s.registration_type === 'registered' ? 'blue' : 'gray'} /></View>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: colors.muted, fontSize: 11 }}>{s.owed > 0 ? 'You owe' : s.owed < 0 ? 'Credit with supplier' : 'Settled'}</Text>
                {s.owed !== 0 ? <Money paise={Math.abs(s.owed)} bold color={s.owed > 0 ? colors.red : colors.green} /> : null}
              </View>
            </Row>
          </Card>
        ))}
      </Screen>
      <FAB icon="plus" label="Supplier" style={{ position: 'absolute', right: 16, bottom: 16 }} onPress={() => router.push('/supplier-edit')} />
    </View>
  );
}
