import React, { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Row, Screen, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { PickerModal } from '@/ui/PickerModal';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useAction, useDbQuery, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { addStockMovement, voidStockMovement, MANUAL_STOCK_TYPES, STOCK_TYPE_LABEL, type ManualStockType, restoreStockMovement } from '@/services/masterData';
import { getOpsSettings } from '@/services/opsSettings';
import { ReportTableView } from '@/ui/ReportTableView';
import { buildOpsReport } from '@/repos/opsReports';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { listProducts, listStockMovements, stockLevels } from '@/repos/queries';
import { milliToDecimal } from '@/domain/money';

type View = 'stock' | 'log' | 'daily';
const MANUAL: string[] = MANUAL_STOCK_TYPES;
const DAY_PRESETS: RangePreset[] = ['this_week', 'this_month', 'last_month'];
const SIGNED: ManualStockType[] = ['correction', 'adjustment'];

export default function Inventory() {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const undoable = useUndoable();
  const [dayPreset, setDayPreset] = useState<RangePreset>('this_month');
  const [dayProduct, setDayProduct] = useState('');
  const { data } = useDbQuery(async (db) => {
    const stock = await stockLevels(db);
    const pid = dayProduct || stock[0]?.id || '';
    return {
      stock, log: await listStockMovements(db), products: await listProducts(db, '', true), ops: await getOpsSettings(db),
      daily: pid ? await buildOpsReport(db, 'inv_daily', resolveRange(dayPreset, todayIso()), todayIso(), { productId: pid }) : null,
    };
  }, [dayPreset, dayProduct]);
  const [view, setView] = useState<View>('stock');
  const [picker, setPicker] = useState(false);
  const [dlg, setDlg] = useState<{ productId: string; name: string; uom: string } | null>(null);
  const [type, setType] = useState<ManualStockType>('production');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(todayIso());
  const [notes, setNotes] = useState('');

  if (!data) return <Screen><Loading /></Screen>;

  const open = (productId: string, name: string, uom: string) => { setDate(todayIso()); setType('production'); setQty(''); setNotes(''); setDlg({ productId, name, uom }); };
  const save = async () => {
    if (!dlg) return;
    const ok = await run(() => addStockMovement(env, { productId: dlg.productId, type, quantity: qty, date, notes }));
    if (ok) { setDlg(null); setQty(''); setNotes(''); }
  };
  const undo = async (id: string) => {
    await undoable(() => voidStockMovement(env, id), () => restoreStockMovement(env, id), 'Stock entry removed');
  };

  // Group the log by day (already sorted newest first).
  const days: { date: string; rows: typeof data.log }[] = [];
  for (const m of data.log) {
    const last = days[days.length - 1];
    if (last && last.date === m.movement_date) last.rows.push(m); else days.push({ date: m.movement_date, rows: [m] });
  }

  return (
    <Screen footer={<Button mode="contained" icon="plus" onPress={() => setPicker(true)}>Add production</Button>}>
      <Stack.Screen options={{ title: 'Inventory' }} />
      <Text style={{ color: colors.muted, marginBottom: spacing.sm }}>Add how much you made each day. When you issue an invoice, the quantity is taken out of stock automatically.</Text>
      <SegmentRow value={view} onChange={setView} options={[{ value: 'stock', label: 'Stock in hand' }, { value: 'log', label: 'Day-wise log' }, { value: 'daily', label: 'Daily report' }]} />

      {view === 'stock' ? (
        data.stock.length === 0 ? (
          <Card><EmptyState title="No stock yet" hint="Tap “Add production”, pick a product and enter how many you made. That product is then tracked automatically." action="Add production" onAction={() => setPicker(true)} /></Card>
        ) : data.stock.map((s) => (
          <Card key={s.id} style={{ marginBottom: spacing.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{s.name}</Text>
              {data.ops.lowStockMilli > 0 && s.remainingMilli <= data.ops.lowStockMilli ? <Chip label="Low stock" tone="red" /> : null}
              <Text style={{ fontWeight: '700', color: s.remainingMilli < 0 ? colors.red : colors.green }}>{milliToDecimal(s.remainingMilli) || '0'} {s.uom}</Text>
            </Row>
            <Text style={{ color: colors.muted, ...typo.caption }}>Made {milliToDecimal(s.producedMilli) || 0} · Sold {milliToDecimal(s.soldMilli) || 0} · Adjusted {milliToDecimal(s.adjustedMilli) || 0}</Text>
            {s.remainingMilli < 0 ? <Text style={{ color: colors.red, ...typo.caption }}>Stock is negative: add production or an adjustment.</Text> : null}
            <Button mode="outlined" compact style={{ alignSelf: 'flex-start', marginTop: 8 }} onPress={() => open(s.id, s.name, s.uom)}>Add production / adjust</Button>
          </Card>
        ))
      ) : view === 'daily' ? (
        <>
          <SegmentRow horizontal value={dayPreset} onChange={setDayPreset} options={DAY_PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
          {data.stock.length > 1 ? <SegmentRow horizontal value={dayProduct || data.stock[0]!.id} onChange={setDayProduct} options={data.stock.map((x) => ({ value: x.id, label: x.name }))} /> : null}
          {data.daily ? <ReportTableView data={data.daily} empty="No stock movement in this period" /> : <Card><EmptyState title="No stock yet" hint="Add production or opening stock first." /></Card>}
        </>
      ) : data.log.length === 0 ? (
        <Card><EmptyState title="No stock entries yet" hint="Production you add and invoices you issue will appear here, day by day." /></Card>
      ) : days.map((d) => (
        <Card key={d.date} style={{ marginBottom: spacing.sm }}>
          <Text style={{ fontWeight: '700', color: colors.navy, marginBottom: 4 }}>{dmy(d.date)}</Text>
          {d.rows.map((m) => (
            <Row key={m.id} style={{ justifyContent: 'space-between', paddingVertical: 4, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600' }}>{m.product_name}</Text>
                {'\n'}<Text style={{ color: colors.muted, ...typo.caption }}>{STOCK_TYPE_LABEL[m.movement_type] ?? m.movement_type}{m.notes ? ` · ${m.notes}` : ''}</Text>
              </Text>
              <Chip label={`${m.quantity_milli > 0 ? '+' : ''}${milliToDecimal(m.quantity_milli) || '0'} ${m.uom}`} tone={m.quantity_milli < 0 ? 'red' : 'green'} />
              {MANUAL.includes(m.movement_type) && !m.source_key ? <Button compact textColor={colors.red} onPress={() => void undo(m.id)}>Remove</Button> : m.invoice_id ? <Button compact onPress={() => router.push(`/invoice/${m.invoice_id}`)}>Open</Button> : null}
            </Row>
          ))}
        </Card>
      ))}

      <PickerModal visible={picker} onDismiss={() => setPicker(false)} title="Which product did you make?"
        items={data.products.map((p) => ({ key: p.id as string, title: p.name as string, subtitle: p.uom as string }))}
        emptyHint="No products yet. Add a product in the Products tab first."
        onSelect={(key) => { const p = data.products.find((x) => x.id === key); setPicker(false); if (p) open(p.id as string, p.name as string, p.uom as string); }}
        extraAction={{ label: '+ New product', onPress: () => { setPicker(false); router.push('/product/form'); } }} />

      <Portal>
        <Dialog visible={!!dlg} onDismiss={() => setDlg(null)}>
          <Dialog.Title>{dlg?.name}</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <SegmentRow horizontal value={type} onChange={setType} options={MANUAL_STOCK_TYPES.map((t) => ({ value: t, label: STOCK_TYPE_LABEL[t] ?? t }))} />
            <TextInput mode="outlined" dense label={`${SIGNED.includes(type) ? 'Quantity (negative to reduce)' : 'Quantity'}${dlg ? ` (${dlg.uom})` : ''}`} value={qty} onChangeText={setQty} keyboardType="numeric" />
            <DateField label="Date" value={date} onChange={setDate} />
            <TextInput mode="outlined" dense label="Notes (optional)" value={notes} onChangeText={setNotes} />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setDlg(null)}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
