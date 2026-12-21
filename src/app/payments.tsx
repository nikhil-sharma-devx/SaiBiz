import React from 'react';
import { Linking, Share, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, EmptyState, Loading, Money, Row, Screen, SectionCard, Button } from '@/ui/components';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { listCustomers, listInvoices, listPayments, receivables } from '@/repos/queries';
import { getRow } from '@/db/rowStore';
import { useSession } from '@/state/session';
import { reminderMessage } from '@/export/actions';
import type { Db } from '@/db/types';
import { toast, toastError } from '@/ui/toast';

const waNumber = (phone?: string | null) => {
  const d = (phone ?? '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  return d.length >= 11 ? d : null;
};

async function sendReminder(db: Db, companyId: string, customerKey: string, name: string) {
  const company = await getRow(db, 'companies', companyId);
  const invs = (await listInvoices(db, { customerId: customerKey, archived: 'all' })).filter((i) => i.status === 'issued' && i.outstanding_paise > 0);
  const list = invs.length ? invs : (await listInvoices(db, { archived: 'all' })).filter((i) => i.status === 'issued' && i.outstanding_paise > 0 && i.buyer_name === name);
  if (list.length === 0) { toast('Nothing outstanding to remind about.', { tone: 'info' }); return; }
  const text = reminderMessage(name, String(company?.name ?? ''), list.map((i) => ({ number: String(i.invoice_number), date: i.invoice_date, due: i.outstanding_paise })));
  const cust = (await listCustomers(db, '', true)).find((c) => c.id === customerKey);
  const num = waNumber(cust?.phone as string | undefined);
  if (num) {
    const url = `whatsapp://send?phone=${num}&text=${encodeURIComponent(text)}`;
    try { if (await Linking.canOpenURL(url)) { await Linking.openURL(url); return; } } catch { /* fall through to the share sheet */ }
  }
  await Share.share({ message: text });
}

export default function Payments() {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const { data } = useDbQuery(async (db) => ({ rec: await receivables(db, todayIso()), pays: (await listPayments(db)).slice(0, 30) }), []);
  if (!data) return <Screen><Loading /></Screen>;
  const { rec, pays } = data;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Payments & receivables' }} />
      <Row style={{ marginBottom: spacing.md }}>
        {[['Billed', rec.billed, colors.text], ['Received', rec.received, colors.green], ['Outstanding', rec.outstanding, colors.orange]].map(([k, v, c]) => (
          <Card key={k as string} style={{ flex: 1, padding: spacing.sm }}><Text style={{ color: colors.muted, ...typo.caption }}>{k as string}</Text><Money paise={v as number} bold color={c as string} /></Card>
        ))}
      </Row>

      <SectionCard title={`Overdue invoices (${rec.overdueInvoices.length})`}>
        {rec.overdueInvoices.length === 0 ? <Text style={{ color: colors.muted }}>No overdue invoices.</Text> : rec.overdueInvoices.map((i) => (
          <Card key={i.id} onPress={() => router.push(`/invoice/${i.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{i.invoice_number}</Text><Money paise={i.outstanding_paise} bold color={colors.red} /></Row>
            <Text style={{ color: colors.muted }}>{i.buyer_name} · due {dmy(i.due_date)}</Text>
          </Card>
        ))}
      </SectionCard>

      <SectionCard title="Pending by customer">
        {rec.customers.length === 0 ? <EmptyState title="Nothing pending" hint="Great: all issued invoices are paid." /> : rec.customers.map((c) => (
          <Row key={c.id} style={{ justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 6 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600' }}>{c.name}</Text>
              {c.overdue > 0 ? <Text style={{ color: colors.red, ...typo.caption }}>₹{(c.overdue / 100).toLocaleString('en-IN')} overdue</Text> : null}
            </View>
            <Money paise={c.outstanding} bold />
            <Button compact icon="whatsapp" onPress={() => sendReminder(env.db, companyId, c.id, c.name).catch((e: Error) => toastError('Could not prepare reminder', e.message))}>Remind</Button>
          </Row>
        ))}
      </SectionCard>

      <SectionCard title="Recent payments">
        {pays.length === 0 ? <Text style={{ color: colors.muted }}>No payments recorded yet.</Text> : pays.map((p) => (
          <Row key={p.id as string} style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}><Text>{p.buyer_name} · {p.invoice_number}</Text><Text style={{ color: colors.muted, ...typo.caption }}>{dmy(p.payment_date as string)} · {p.method as string}{p.reference ? ` · ${p.reference as string}` : ''}</Text></View>
            <Money paise={p.amount_paise as number} bold color={colors.green} />
          </Row>
        ))}
      </SectionCard>
    </Screen>
  );
}

