import React, { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, EmptyState, Loading, Row, Screen, SegmentRow } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, spacing } from '@/ui/theme';
import { todayIso, useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { addStockMovement } from '@/services/masterData';
import { stockLevels } from '@/repos/queries';
import { getRow } from '@/db/rowStore';
import { milliToDecimal } from '@/domain/money';

export default function Inventory() {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const run = useAction();
  const { data } = useDbQuery(async (db) => ({ enabled: !!(await getRow(db, 'companies', companyId))?.inventory_enabled, stock: await stockLevels(db) }), [companyId]);
  const [dlg, setDlg] = useState<{ productId: string; name: string } | null>(null);
  const [type, setType] = useState<'production' | 'adjustment'>('production');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(todayIso());
  const [notes, setNotes] = useState('');

  if (!data) return <Screen><Loading /></Screen>;
  if (!data.enabled) {
    return (
      <Screen><Stack.Screen options={{ title: 'Inventory' }} />
        <Card><EmptyState title="Inventory tracking is off" hint="It is optional. Turn it on in Business profile, then mark the products that should track stock. Invoices only deduct stock for those products." action="Open Business profile" onAction={() => router.push('/profile')} /></Card>
      </Screen>
    );
  }
  const save = async () => {
    if (!dlg) return;
    const ok = await run(() => addStockMovement(env, { productId: dlg.productId, type, quantity: qty, date, notes }));
    if (ok) { setDlg(null); setQty(''); setNotes(''); }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Inventory' }} />
      {data.stock.length === 0 ? <Card><EmptyState title="No stock-tracked products" hint="Open a product and switch on “Track stock”." action="Go to products" onAction={() => router.push('/(tabs)/products')} /></Card> : data.stock.map((s) => (
        <Card key={s.id} style={{ marginBottom: spacing.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', fontSize: 15 }}>{s.name}</Text>
            <Text style={{ fontWeight: '700', color: s.remainingMilli < 0 ? colors.red : colors.green }}>{milliToDecimal(s.remainingMilli) || '0'} {s.uom}</Text>
          </Row>
          <Text style={{ color: colors.muted, fontSize: 12 }}>Produced {milliToDecimal(s.producedMilli) || 0} · Sold {milliToDecimal(s.soldMilli) || 0} · Adjusted {milliToDecimal(s.adjustedMilli) || 0}</Text>
          {s.remainingMilli < 0 ? <Text style={{ color: colors.red, fontSize: 12 }}>Stock is negative: record production or an adjustment.</Text> : null}
          <Button mode="outlined" compact style={{ alignSelf: 'flex-start', marginTop: 8 }} onPress={() => setDlg({ productId: s.id, name: s.name })}>Production / adjust</Button>
        </Card>
      ))}
      <Portal>
        <Dialog visible={!!dlg} onDismiss={() => setDlg(null)}>
          <Dialog.Title>{dlg?.name}</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <SegmentRow value={type} onChange={setType} options={[{ value: 'production', label: 'Production' }, { value: 'adjustment', label: 'Adjustment (+/−)' }]} />
            <TextInput mode="outlined" dense label={type === 'adjustment' ? 'Quantity (negative to reduce)' : 'Quantity produced'} value={qty} onChangeText={setQty} keyboardType="numeric" />
            <DateField label="Date" value={date} onChange={setDate} />
            <TextInput mode="outlined" dense label="Notes" value={notes} onChangeText={setNotes} />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setDlg(null)}>Cancel</Button><Button mode="contained" onPress={save}>Save</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}

