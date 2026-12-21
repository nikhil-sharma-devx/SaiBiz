import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, Chip, EmptyState, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ExportBar } from '@/ui/ExportBar';
import { LabourPaymentDialog, ProductionDialog } from '@/ui/labourDialogs';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { voidLabourPayment, voidProduction, restoreProduction, restoreLabourPayment } from '@/services/labourService';
import { getOpsSettings } from '@/services/opsSettings';
import { getGroup, groupLedger, listGroups, listProduction, membersOfGroupOn } from '@/repos/labourQueries';
import { buildOpsReport } from '@/repos/opsReports';
import { toReportTable, toSheet } from '@/repos/reportDefs';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { formatINR } from '@/domain/money';

type Type = 'all' | 'production' | 'payment';

export default function GroupDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const undoable = useUndoable();
  const today = todayIso();
  const [type, setType] = useState<Type>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dlg, setDlg] = useState<'production' | 'payment' | null>(null);
  const [editId, setEditId] = useState<string | null>(null);

  const { data } = useDbQuery(async (db) => ({
    group: await getGroup(db, id), ledger: await groupLedger(db, id, { from: from || undefined, to: to || undefined, type }), all: await groupLedger(db, id),
    entries: await listProduction(db, { groupId: id }), members: await membersOfGroupOn(db, id, today), groups: await listGroups(db, true), settings: await getOpsSettings(db),
  }), [id, type, from, to]);

  const entryById = useMemo(() => new Map((data?.entries ?? []).map((e) => [e.id, e])), [data]);
  if (!data) return <Screen><Loading /></Screen>;
  const { group, ledger, all, members, groups, settings } = data;
  if (!group) return <Screen><EmptyState title="Labour group not found" /></Screen>;
  const t = all.totals;
  const name = `Labour_ledger_${group.name}_${from || 'all'}_${to || today}`;
  const makeReport = () => buildOpsReport(env.db, 'ledger', { from: from || '0000-01-01', to: to || '9999-12-31' }, today, { groupId: id, ledgerType: type });

  const remove = async (row: { kind: string; id: string }) => {
    const prod = row.kind === 'production';
    await undoable(
      () => (prod ? voidProduction(env, row.id) : voidLabourPayment(env, row.id)),
      () => (prod ? restoreProduction(env, row.id) : restoreLabourPayment(env, row.id)),
      prod ? 'Production entry removed' : 'Payment voided',
    );
  };

  return (
    <Screen footer={
      <Row>
        <Button mode="outlined" icon="wall" onPress={() => { setEditId(null); setDlg('production'); }} style={{ flex: 1 }}>Add production</Button>
        <Button mode="contained" icon="cash" onPress={() => setDlg('payment')} style={{ flex: 1 }}>Record payment</Button>
      </Row>}>
      <Stack.Screen options={{ title: group.name }} />

      <Card style={{ marginBottom: spacing.md, gap: 4 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="titleMedium" style={{ fontWeight: '700', flex: 1 }}>{group.name}</Text>
          {t.status === 'pending' ? <Chip label="Payment pending" tone="orange" /> : t.status === 'advance' ? <Chip label="Advance payment" tone="blue" /> : <Chip label="Settled" tone="green" />}
        </Row>
        <Text style={{ color: colors.muted, ...typo.caption }}>{[group.contactPerson, group.phone, group.workCategory, `₹${(group.defaultRatePaise / 100).toFixed(2)} per ${group.unit}`, group.isActive ? null : 'Inactive'].filter(Boolean).join(' · ')}</Text>
        <KeyValue k="Total production value" v={formatINR(t.earnedPaise)} />
        <KeyValue k="Total payments" v={<Money paise={t.paidPaise} color={colors.green} />} />
        <KeyValue k="Payment pending" v={<Money paise={t.pendingPaise} color={t.pendingPaise ? colors.orange : colors.text} />} />
        <KeyValue k="Advance (carried forward)" v={<Money paise={t.advancePaise} color={t.advancePaise ? colors.accent : colors.text} />} />
        <KeyValue k="Current balance" v={<Money paise={t.balancePaise} bold />} bold />
        <KeyValue k="Last payment" v={t.lastPaymentDate ? dmy(t.lastPaymentDate) : '—'} />
        <Text style={{ color: colors.muted, ...typo.caption }}>Balance = earned − paid. Below zero means an advance; it is used up by future production.</Text>
        <Button compact onPress={() => router.push(`/labour/group-form?id=${id}`)} style={{ alignSelf: 'flex-start' }}>Edit group</Button>
      </Card>

      <SectionCard title="Ledger">
        <SegmentRow value={type} onChange={setType} options={[{ value: 'all', label: 'All' }, { value: 'production', label: 'Production' }, { value: 'payment', label: 'Payments' }]} />
        <Row>
          <View style={{ flex: 1 }}><DateField label="From" optional value={from} onChange={setFrom} /></View>
          <View style={{ flex: 1 }}><DateField label="To" optional value={to} onChange={setTo} /></View>
        </Row>
        {ledger.rows.length === 0 ? <Text style={{ color: colors.muted }}>No entries match. Production and payments appear here in date order with a running balance.</Text> : ledger.rows.map((r) => (
          <View key={`${r.kind}-${r.id}`} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, gap: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700' }}>{dmy(r.date)}</Text>
              <Text style={{ color: r.balancePaise > 0 ? colors.orange : r.balancePaise < 0 ? colors.accent : colors.green, fontWeight: '700' }}>
                {r.balancePaise < 0 ? `−${formatINR(-r.balancePaise)} advance` : r.balancePaise === 0 ? 'Settled' : `${formatINR(r.balancePaise)} pending`}
              </Text>
            </Row>
            <Text style={{ ...typo.caption }}>{r.description}</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: colors.muted, ...typo.caption }}>{r.kind === 'production' ? `Earned ${formatINR(r.earnedPaise)}` : `Paid ${formatINR(r.paidPaise)}`}</Text>
              <Row>
                {r.kind === 'production' && entryById.get(r.id) ? <Button compact onPress={() => { setEditId(r.id); setDlg('production'); }}>Edit</Button> : null}
                <Button compact textColor={colors.red} onPress={() => void remove(r)}>Remove</Button>
              </Row>
            </Row>
          </View>
        ))}
      </SectionCard>

      <SectionCard title={`Members today (${members.length})`} right={<Button compact onPress={() => router.push('/labour/members')}>Manage</Button>}>
        {members.length === 0 ? <Text style={{ color: colors.muted }}>No members assigned. Payment does not depend on this list.</Text> : <Text>{members.map((m) => m.name).join(', ')}</Text>}
        <Button compact mode="outlined" icon="clipboard-check-outline" onPress={() => router.push(`/labour/attendance?groupId=${id}`)} style={{ alignSelf: 'flex-start' }}>Mark attendance</Button>
      </SectionCard>

      <SectionCard title="Export ledger" collapsible initiallyOpen={false}>
        <ExportBar message={`Labour ledger · ${group.name}`}
          makePdf={async () => [await generateReportPdf(env.db, companyId, toReportTable(await makeReport()), name)]}
          makeXlsx={async () => generateTableXlsx([toSheet(await makeReport())], name)} />
      </SectionCard>

      <ProductionDialog visible={dlg === 'production'} onDismiss={() => { setDlg(null); setEditId(null); }} groups={groups} settings={settings} groupId={id} initial={editId ? entryById.get(editId) : null} />
      <LabourPaymentDialog visible={dlg === 'payment'} onDismiss={() => setDlg(null)} groups={groups} groupId={id} balancePaise={t.balancePaise} />
    </Screen>
  );
}
