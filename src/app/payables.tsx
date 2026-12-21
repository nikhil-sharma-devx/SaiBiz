import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, EmptyState, KeyValue, Money, Row, Screen, SectionCard } from '@/ui/components';
import { ExportBar } from '@/ui/ExportBar';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { listPurchases, payablesSummary, supplierBalances } from '@/repos/purchaseQueries';
import { generateReportPdf } from '@/export/actions';
import { payablesTable } from '@/export/purchaseReports';
import { formatINR } from '@/domain/money';

export default function Payables() {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const [today] = useState(todayIso());
  const { data } = useDbQuery(async (db) => ({
    sum: await payablesSummary(db, today), bySupplier: await supplierBalances(db, today),
    open: (await listPurchases(db, { today, archived: 'all' })).filter((b) => b.outstanding_paise > 0).sort((a, b) => String(a.due_date ?? '9999').localeCompare(String(b.due_date ?? '9999'))),
  }), []);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Payables' }} />
      <Card style={{ marginBottom: spacing.md }}>
        <KeyValue k="Total you owe suppliers" v={<Money paise={data?.sum.outstandingPaise ?? 0} bold color={colors.red} />} bold />
        <KeyValue k="Overdue bills" v={String(data?.sum.overdueBills.length ?? 0)} />
      </Card>
      {(data?.open.length ?? 0) === 0 ? <EmptyState title="Nothing to pay" hint="Bills with an unpaid balance appear here, earliest due date first." /> : (
        <SectionCard title="Open bills, by due date">
          {data!.open.map((b) => (
            <Row key={String(b.id)} style={{ paddingVertical: 4 }}>
              <View style={{ flex: 1 }}>
                <Text onPress={() => router.push({ pathname: '/purchase/[id]', params: { id: String(b.id) } })} style={{ fontWeight: '600' }}>{String(b.supplier_name)} · {String(b.supplier_invoice_no ?? '')}</Text>
                <Text style={{ ...typo.caption, color: b.payment_status === 'overdue' ? colors.red : colors.muted }}>{b.due_date ? `${b.payment_status === 'overdue' ? 'Overdue since' : 'Due'} ${dmy(b.due_date as string)}` : 'No due date'}</Text>
              </View>
              <Text style={{ fontWeight: '700' }}>{formatINR(b.outstanding_paise)}</Text>
            </Row>
          ))}
        </SectionCard>
      )}
      {(data?.bySupplier.length ?? 0) > 0 ? (
        <SectionCard title="By supplier">
          {data!.bySupplier.map((s) => <KeyValue key={s.id} k={s.name} v={formatINR(s.outstandingPaise)} />)}
          <ExportBar message={`Supplier payables as on ${dmy(today)}: ${formatINR(data!.sum.outstandingPaise)}`} makePdf={async () => [await generateReportPdf(env.db, companyId, payablesTable(data!.bySupplier), `Payables_${today}`)]} />
        </SectionCard>
      ) : null}
    </Screen>
  );
}
