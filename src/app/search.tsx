import React, { useEffect, useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { Searchbar, Text } from 'react-native-paper';
import { Card, EmptyState, Money, Row, Screen, SectionCard, StatusChip } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { dmy, useDbQuery } from '@/ui/hooks';
import { globalSearch } from '@/repos/queries';

export default function Search() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(t); }, [q]);
  const { data } = useDbQuery((db) => globalSearch(db, debounced), [debounced]);
  const none = data && data.invoices.length + data.customers.length + data.payments.length === 0;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Search' }} />
      <Searchbar autoFocus placeholder="Invoice no., customer, GSTIN, phone, product, payment ref, challan…" value={q} onChangeText={setQ} style={{ marginBottom: spacing.md }} />
      {debounced.trim().length < 2 ? <Text style={{ color: colors.muted }}>Type at least 2 characters. Search works offline.</Text> : none ? <EmptyState title="Nothing found" /> : null}
      {data && data.invoices.length > 0 ? (
        <SectionCard title={`Invoices (${data.invoices.length})`}>
          {data.invoices.map((i) => (
            <Card key={i.id} onPress={() => router.push(i.status === 'draft' ? `/invoice/new?id=${i.id}` : `/invoice/${i.id}`)} style={{ padding: spacing.md }}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{i.invoice_number ?? 'Draft'}</Text><Money paise={i.grand_total_paise} bold /></Row>
              <Row style={{ justifyContent: 'space-between' }}><Text style={{ color: colors.muted, flex: 1 }} numberOfLines={1}>{i.buyer_name} · {dmy(i.invoice_date)}</Text><StatusChip status={i.payment_status} /></Row>
            </Card>
          ))}
        </SectionCard>
      ) : null}
      {data && data.customers.length > 0 ? (
        <SectionCard title={`Customers (${data.customers.length})`}>
          {data.customers.map((c) => (
            <Card key={c.id as string} onPress={() => router.push(`/customer/${c.id}`)} style={{ padding: spacing.md }}>
              <Text style={{ fontWeight: '700' }}>{c.name as string}</Text>
              <Text style={{ color: colors.muted }}>{[c.phone, c.id_number].filter(Boolean).join(' · ')}</Text>
            </Card>
          ))}
        </SectionCard>
      ) : null}
      {data && data.payments.length > 0 ? (
        <SectionCard title={`Payments (${data.payments.length})`}>
          {data.payments.map((p) => (
            <Card key={p.id as string} onPress={() => router.push(`/invoice/${p.invoice_id as string}`)} style={{ padding: spacing.md }}>
              <Text>{String(p.buyer_name)} · {String(p.invoice_number)}</Text>
              <Text style={{ color: colors.muted }}>{dmy(p.payment_date as string)} · {p.method as string} · {p.reference as string}</Text>
            </Card>
          ))}
        </SectionCard>
      ) : null}
    </Screen>
  );
}
